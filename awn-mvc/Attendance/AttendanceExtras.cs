using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Attendance;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record StaffAttendanceInput([Required] string Status, string? Revision, DateTimeOffset? ClockIn, DateTimeOffset? ClockOut, [Required, StringLength(500)] string Note);
public sealed partial class AttendanceService
{
    public async Task<object> ClassesAsync(AccountSession a, Guid? requested, DateOnly? requestedDate, CancellationToken ct)
    {
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "attendance.read", ct);
        var date = requestedDate ?? scope.Today;
        var own = a.Role == "teacher" ? " AND EXISTS(SELECT 1 FROM academic.TeachingAssignment ta JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE ta.ClassSectionId=cl.ClassSectionId AND ta.Status='active' AND u.UserId=@u AND @d BETWEEN term.StartDate AND term.EndDate)" : "";
        if (a.Role is not ("teacher" or "school_admin" or "principal"))
            throw new OperationProblem(403, "لا تملك صلاحية كشف الشعب.");
        var records = new List<object>();
        await using var cmd = Command(c, null, "SELECT cl.ClassSectionId AS id,CONCAT(cl.Name,N' / ',y.Name) AS name FROM academic.ClassSection cl JOIN core.SchoolYear y ON y.SchoolYearId=cl.SchoolYearId WHERE cl.SchoolId=@s AND cl.Status<>'archived' AND @d BETWEEN y.StartDate AND y.EndDate" + own + " ORDER BY cl.Name,cl.ClassSectionId;", ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue)));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
            records.Add(Row(r));
        return new
        {
            records,
            date
        };
    }
    public async Task<object> StaffAsync(AccountSession a, Guid? requested, DateOnly? requestedDate, int offset, int limit, CancellationToken ct)
    {
        Paging(offset, limit);
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "staff.attendance.manage", ct);
        var date = requestedDate ?? scope.Today;
        var sql = "FROM people.EmployeeProfile e JOIN people.Person p ON p.PersonId=e.PersonId LEFT JOIN attendance.EmployeeAttendance at ON at.EmployeeId=e.EmployeeId AND at.WorkDate=@d AND at.ShiftCode=N'default' WHERE e.SchoolId=@s AND(e.HireDate IS NULL OR e.HireDate<=@d) AND(e.TerminationDate IS NULL OR e.TerminationDate>=@d) AND e.EmploymentStatus<>'archived'";
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue)), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Command(c, null, "SELECT COUNT(*) " + sql, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        var records = new List<object>();
        await using (var cmd = Command(c, null, "SELECT e.EmployeeId AS employeeId,CONCAT(p.GivenName,N' ',p.FamilyName) AS name,e.EmployeeNumber AS code,at.StatusCode AS status,at.ClockInAtUtc AS clockIn,at.ClockOutAtUtc AS clockOut,at.RowVersion AS revision,CONVERT(bit,CASE WHEN EXISTS(SELECT 1 FROM attendance.LeaveRequest lr WHERE lr.SchoolId=e.SchoolId AND lr.EmployeeId=e.EmployeeId AND lr.Status='approved' AND @d BETWEEN lr.StartDate AND lr.EndDate AND lr.StartTimeLocal IS NULL) THEN 1 ELSE 0 END) AS onLeave " + sql + " ORDER BY e.EmployeeNumber,e.EmployeeId OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                records.Add(Row(r));
        return new
        {
            records,
            total,
            offset,
            limit,
            date
        };
    }
    public async Task<object> SaveStaffAsync(AccountSession a, Guid? requested, Guid employee, DateOnly date, StaffAttendanceInput x, CancellationToken ct)
    {
        Text(x.Note, 500, "سبب تعديل الدوام");
        if (x.Status is not ("present" or "absent" or "late" or "excused" or "on_leave") || x.ClockOut is not null && x.ClockIn is null || x.ClockIn > x.ClockOut || x.Status is "absent" or "on_leave" && (x.ClockIn is not null || x.ClockOut is not null) || x.ClockIn > DateTimeOffset.UtcNow || x.ClockOut > DateTimeOffset.UtcNow)
            throw new OperationProblem(400, "تحقق من حالة الدوام وأوقات الدخول والخروج.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "staff.attendance.manage", ct);
        if (date > scope.Today)
            throw new OperationProblem(400, "لا يمكن تسجيل دوام مستقبلي.");
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM people.EmployeeProfile WITH(UPDLOCK,HOLDLOCK) WHERE EmployeeId=@e AND SchoolId=@s AND EmploymentStatus<>'archived' AND(HireDate IS NULL OR HireDate<=@d) AND(TerminationDate IS NULL OR TerminationDate>=@d);", ("@e", SqlDbType.UniqueIdentifier, employee), ("@s", SqlDbType.UniqueIdentifier, school), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue))))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) != 1)
                throw new OperationProblem(404, "الموظف غير متاح في هذا التاريخ.");
        if (x.ClockIn is not null || x.ClockOut is not null)
        {
            await using var tz = Command(c, t, "SELECT TimeZoneId FROM core.School WHERE SchoolId=@s;", ("@s", SqlDbType.UniqueIdentifier, school));
            var zone = TimeZoneInfo.FindSystemTimeZoneById((string)(await tz.ExecuteScalarAsync(ct))!);
            if (x.ClockIn is DateTimeOffset clockIn && DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(clockIn, zone).DateTime) != date || x.ClockOut is DateTimeOffset clockOut && DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(clockOut, zone).DateTime) != date)
                throw new OperationProblem(400, "أوقات الدوام يجب أن تكون في يوم العمل بتوقيت المدرسة.");
        }
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM attendance.LeaveRequest WHERE EmployeeId=@e AND SchoolId=@s AND Status='approved' AND @d BETWEEN StartDate AND EndDate AND StartTimeLocal IS NULL;", ("@e", SqlDbType.UniqueIdentifier, employee), ("@s", SqlDbType.UniqueIdentifier, school), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue))))
        {
            var leave = Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0;
            if (leave && x.Status is "present" or "late" || !leave && x.Status == "on_leave")
                throw new OperationProblem(409, "حالة الدوام لا تطابق الإجازة المعتمدة لهذا اليوم.");
        }
        var ps = new (string, SqlDbType, object?)[] { ("@e", SqlDbType.UniqueIdentifier, employee), ("@s", SqlDbType.UniqueIdentifier, school), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue)) };
        string? revision = null;
        Guid id = Guid.NewGuid();
        await using (var cmd = Command(c, t, "SELECT EmployeeAttendanceId,RowVersion FROM attendance.EmployeeAttendance WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND EmployeeId=@e AND WorkDate=@d AND ShiftCode=N'default';", ps))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            if (await r.ReadAsync(ct))
            {
                id = r.GetGuid(0);
                revision = Convert.ToBase64String((byte[])r[1]);
            }
        if (revision != x.Revision)
            throw new OperationProblem(409, "تغير سجل الدوام؛ حدّث القائمة قبل الحفظ.");
        await using (var cmd = Command(c, t, revision is null ? "INSERT attendance.EmployeeAttendance(EmployeeAttendanceId,SchoolId,EmployeeId,WorkDate,StatusCode,ClockInAtUtc,ClockOutAtUtc,Source,RecordedByUserId) VALUES(@id,@s,@e,@d,@status,@in,@out,'manual',@u);" : "UPDATE attendance.EmployeeAttendance SET StatusCode=@status,ClockInAtUtc=@in,ClockOutAtUtc=@out,RecordedByUserId=@u WHERE EmployeeAttendanceId=@id;", ps.Concat(new (string, SqlDbType, object?)[] { ("@id", SqlDbType.UniqueIdentifier, id), ("@status", SqlDbType.VarChar, x.Status), ("@in", SqlDbType.DateTime2, x.ClockIn?.UtcDateTime), ("@out", SqlDbType.DateTime2, x.ClockOut?.UtcDateTime), ("@u", SqlDbType.UniqueIdentifier, a.Id) }).ToArray()))
            await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, "attendance.staff.save", "attendance.EmployeeAttendance", id, new
        {
            x.Note,
            x.Status,
            x.ClockIn,
            x.ClockOut
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
}
