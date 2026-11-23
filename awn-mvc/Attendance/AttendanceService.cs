using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Attendance;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AttendanceMark(Guid EnrollmentId, [StringLength(20)] string? Status, [StringLength(500)] string? Reason);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AttendanceInput([Required] string Revision, [Required] string Action, [Required, StringLength(500)] string Note, [Required, MaxLength(1000)] List<AttendanceMark> Records);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AttendanceDecision([Required] string Revision, [Required] string Action, [Required, StringLength(500)] string Note);

internal sealed record RegisterData(Guid? Id, Guid ClassId, Guid? PeriodId, string Status, string Revision, List<Dictionary<string, object?>> Records, string ClassName, string SubjectName);
public sealed partial class AttendanceService(SqlAccountStore accounts)
{
    private static readonly string[] Marks = ["present", "absent", "late", "excused", "left_early"];
    private async Task<RegisterData> Register(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, Guid lesson, DateOnly date, bool daily, CancellationToken ct)
    {
        var own = a.Role == "teacher" ? " AND(EXISTS(SELECT 1 FROM people.EmployeeProfile em JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE u.UserId=@u AND em.EmployeeId=x.EmployeeId) OR EXISTS(SELECT 1 FROM attendance.CoverAssignment ca JOIN people.EmployeeProfile em ON em.EmployeeId=ca.SubstituteEmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE ca.SchoolId=l.SchoolId AND ca.TimetableLessonId=l.TimetableLessonId AND ca.CoverDate=@d AND ca.Status='active' AND u.UserId=@u))" : "";
        await using var cmd = Command(c, t, "SELECT x.ClassSectionId,l.PeriodId,cl.Name,su.Name FROM academic.TimetableLesson l JOIN academic.TeachingAssignment x ON x.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.ClassSection cl ON cl.ClassSectionId=x.ClassSectionId JOIN academic.Subject su ON su.SubjectId=x.SubjectId JOIN core.AcademicTerm term ON term.TermId=x.TermId WHERE l.SchoolId=@s AND l.TimetableLessonId=@l AND @d BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,term.EndDate) AND @d BETWEEN term.StartDate AND term.EndDate AND l.DayOfWeek=@day" + own + ";", ("@s", SqlDbType.UniqueIdentifier, school), ("@l", SqlDbType.UniqueIdentifier, lesson), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue)), ("@day", SqlDbType.TinyInt, ((int)date.DayOfWeek + 6) % 7 + 1), ("@u", SqlDbType.UniqueIdentifier, a.Id));
        Guid cls;
        Guid? period;
        string cn, sn;
        if (daily)
        {
            cmd.CommandText = "SELECT cl.ClassSectionId,NULL,cl.Name,N'الحضور الصباحي' FROM academic.ClassSection cl JOIN core.SchoolYear y ON y.SchoolYearId=cl.SchoolYearId WHERE cl.SchoolId=@s AND cl.ClassSectionId=@l AND @d BETWEEN y.StartDate AND y.EndDate" + (a.Role == "teacher" ? " AND EXISTS(SELECT 1 FROM academic.TeachingAssignment ta JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE ta.ClassSectionId=cl.ClassSectionId AND ta.Status='active' AND u.UserId=@u AND @d BETWEEN term.StartDate AND term.EndDate)" : "") + ";";
        }
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (!await r.ReadAsync(ct))
                throw new OperationProblem(404, "الحصة غير متاحة لهذا الحساب والتاريخ.");
            cls = r.GetGuid(0);
            period = r.IsDBNull(1) ? null : r.GetGuid(1);
            cn = r.GetString(2);
            sn = r.GetString(3);
        }
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@class", SqlDbType.UniqueIdentifier, cls), ("@period", SqlDbType.UniqueIdentifier, period), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue)), ("@l", SqlDbType.UniqueIdentifier, daily ? null : lesson), ("@type", SqlDbType.VarChar, daily ? "student_day" : "student_class") };
        Guid? id = null;
        string status = "new", stamp = "new";
        await using (var query = Command(c, t, "SELECT AttendanceSessionId,Status,RowVersion,TimetableLessonId FROM attendance.AttendanceSession " + (t is not null ? "WITH(UPDLOCK,HOLDLOCK) " : "") + "WHERE SchoolId=@s AND SessionType=@type AND ClassSectionId=@class AND(PeriodId=@period OR(PeriodId IS NULL AND @period IS NULL)) AND SessionDate=@d AND Status<>'cancelled';", ps))
        await using (var r = await query.ExecuteReaderAsync(ct))
        {
            if (await r.ReadAsync(ct))
            {
                id = r.GetGuid(0);
                status = r.GetString(1);
                stamp = Convert.ToBase64String((byte[])r[2]);
                if (!r.IsDBNull(3) && r.GetGuid(3) != lesson)
                    throw new OperationProblem(409, "يوجد كشف تاريخي لحصة أخرى في الوقت نفسه؛ راجع الإدارة.");
            }
        }
        var records = new List<Dictionary<string, object?>>();
        await using (var query = Command(c, t, "SELECT e.EnrollmentId AS enrollmentId,s.StudentId AS studentId,s.StudentNumber AS code,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS name,sa.StatusCode AS status,sa.Reason AS reason FROM people.StudentEnrollment e JOIN people.StudentProfile s ON s.StudentId=e.StudentId JOIN people.Person p ON p.PersonId=s.PersonId LEFT JOIN attendance.StudentAttendance sa ON sa.EnrollmentId=e.EnrollmentId AND sa.AttendanceSessionId=@id WHERE e.SchoolId=@s AND e.ClassSectionId=@class AND e.Status<>'cancelled' AND @d BETWEEN e.StartDate AND COALESCE(e.EndDate,'99991231') ORDER BY s.StudentNumber,e.EnrollmentId;", ps.Append(("@id", SqlDbType.UniqueIdentifier, (object?)id)).ToArray()))
        await using (var r = await query.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                records.Add(Row(r));
        var revision = Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(stamp + "|" + string.Join('|', records.Select(r => r["enrollmentId"])))));
        return new(id, cls, period, status, revision, records, cn, sn);
    }
    public async Task<object> GetAsync(AccountSession a, Guid? requested, Guid lesson, DateOnly date, CancellationToken ct, bool daily = false)
    {
        if (a.Role is not ("teacher" or "principal" or "admin"))
            throw new OperationProblem(403, "هذا المسار لكشف حضور الحصة.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, school, "attendance.read", ct);
        var r = await Register(c, null, a, school, lesson, date, daily, ct);
        return new
        {
            id = r.Id,
            lessonId = lesson,
            date,
            status = r.Status,
            revision = r.Revision,
            records = r.Records,
            className = r.ClassName,
            subjectName = r.SubjectName,
            canRecord = await SqlPermissionGate.AllowsAsync(c, null, a, "attendance.record", ct),
            canApprove = await SqlPermissionGate.AllowsAsync(c, null, a, "attendance.approve", ct)
        };
    }
    public async Task<object> SaveAsync(AccountSession a, Guid? requested, Guid lesson, DateOnly date, AttendanceInput x, CancellationToken ct, bool daily = false)
    {
        if (a.Role is not ("teacher" or "principal" or "admin"))
            throw new OperationProblem(403, "لا تملك صلاحية تسجيل الحضور.");
        Text(x.Note, 500, "سبب الحفظ");
        if (x.Action is not ("draft" or "submit") || x.Records is null || x.Records.Count > 1000 || x.Records.Select(r => r.EnrollmentId).Distinct().Count() != x.Records.Count)
            throw new OperationProblem(400, "بيانات الكشف غير صالحة أو مكررة.");
        if (x.Records.Any(r => r.Status is not null && !Marks.Contains(r.Status) || r.Reason?.Length > 500 || r.Status == "excused" && string.IsNullOrWhiteSpace(r.Reason)))
            throw new OperationProblem(400, "تحقق من حالات الحضور وسبب العذر.");
        if (x.Action == "submit" && x.Records.Any(r => r.Status is null))
            throw new OperationProblem(400, "أكمل حالة كل طالب قبل إرسال الكشف.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "attendance.record", ct);
        if (date > scope.Today)
            throw new OperationProblem(400, "لا يمكن تسجيل حضور لتاريخ مستقبلي.");
        var current = await Register(c, t, a, school, lesson, date, daily, ct);
        Revision(current.Revision, x.Revision);
        if (current.Status is not ("new" or "draft"))
            throw new OperationProblem(409, "الكشف مرسل أو مقفل؛ اطلب إعادة فتحه من الإدارة.");
        if (!current.Records.Select(r => (Guid)r["enrollmentId"]!).Order().SequenceEqual(x.Records.Select(r => r.EnrollmentId).Order()))
            throw new OperationProblem(409, "تغيرت قائمة الطلاب؛ حدّث الكشف قبل الحفظ.");
        if (x.Records.Count == 0)
            throw new OperationProblem(400, "لا يمكن حفظ كشف خالٍ من الطلاب.");
        if (daily && a.Role == "teacher")
            await using (var leaveCheck = Command(c, t, "SELECT COUNT(*) FROM attendance.LeaveRequest lr JOIN people.EmployeeProfile em ON em.EmployeeId=lr.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE u.UserId=@u AND lr.SchoolId=@s AND lr.Status='approved' AND @d BETWEEN lr.StartDate AND lr.EndDate AND lr.StartTimeLocal IS NULL;", ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue))))
                if (Convert.ToInt32(await leaveCheck.ExecuteScalarAsync(ct)) > 0)
                    throw new OperationProblem(409, "لديك إجازة معتمدة تغطي هذا اليوم؛ يسجل الحضور موظف مخوّل آخر.");
        if (!daily)
            await using (var lessonCheck = Command(c, t, "SELECT COUNT(*) FROM academic.TimetableLesson l JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.PeriodDefinition pq ON pq.PeriodId=l.PeriodId WHERE l.TimetableLessonId=@l AND l.SchoolId=@s AND l.Status='active' AND a.Status='active' AND NOT EXISTS(SELECT 1 FROM attendance.LeaveRequest lr JOIN people.EmployeeProfile em ON em.EmployeeId=lr.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE u.UserId=@u AND lr.SchoolId=l.SchoolId AND lr.Status='approved' AND @d BETWEEN lr.StartDate AND lr.EndDate AND(lr.StartTimeLocal IS NULL OR(lr.StartTimeLocal<pq.EndTime AND pq.StartTime<lr.EndTimeLocal)));", ("@l", SqlDbType.UniqueIdentifier, lesson), ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue))))
                if (Convert.ToInt32(await lessonCheck.ExecuteScalarAsync(ct)) == 0)
                    throw new OperationProblem(409, "الحصة غير فعالة أو لديك إجازة معتمدة في هذا اليوم.");
        var id = current.Id ?? Guid.NewGuid();
        var ps = new (string, SqlDbType, object?)[] { ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@class", SqlDbType.UniqueIdentifier, current.ClassId), ("@period", SqlDbType.UniqueIdentifier, current.PeriodId), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue)), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@l", SqlDbType.UniqueIdentifier, daily ? null : lesson), ("@type", SqlDbType.VarChar, daily ? "student_day" : "student_class"), ("@status", SqlDbType.VarChar, x.Action == "submit" ? "submitted" : "draft"), ("@json", SqlDbType.NVarChar, JsonSerializer.Serialize(x.Records)) };
        await using (var save = Command(c, t, (current.Id is null ? "INSERT attendance.AttendanceSession(AttendanceSessionId,SchoolId,ClassSectionId,PeriodId,SessionDate,SessionType,TakenByUserId,Status,TimetableLessonId) VALUES(@id,@s,@class,@period,@d,@type,@u,'draft',@l);" : "") + "DELETE attendance.StudentAttendance WHERE AttendanceSessionId=@id; INSERT attendance.StudentAttendance(AttendanceSessionId,SchoolId,EnrollmentId,StatusCode,Reason,Source,RecordedByUserId) SELECT @id,@s,EnrollmentId,Status,Reason,'manual',@u FROM OPENJSON(@json) WITH(EnrollmentId uniqueidentifier '$.EnrollmentId',Status varchar(20) '$.Status',Reason nvarchar(500) '$.Reason') WHERE Status IS NOT NULL; UPDATE attendance.AttendanceSession SET Status=@status,SubmittedAtUtc=CASE WHEN @status='submitted' THEN SYSUTCDATETIME() ELSE NULL END,TimetableLessonId=@l WHERE AttendanceSessionId=@id;", ps))
            await save.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, "attendance." + x.Action, "attendance.AttendanceSession", id, new
        {
            note = x.Note,
            before = current.Records,
            records = x.Records
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
    public async Task<object> DecideAsync(AccountSession a, Guid? requested, Guid lesson, DateOnly date, AttendanceDecision x, CancellationToken ct, bool daily = false)
    {
        Text(x.Note, 500, "سبب القرار");
        if (a.Role is not ("principal" or "admin") || x.Action is not ("lock" or "reopen"))
            throw new OperationProblem(403, "القرار غير مسموح لهذا الدور.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "attendance.approve", ct);
        var current = await Register(c, t, a, school, lesson, date, daily, ct);
        Revision(current.Revision, x.Revision);
        if (current.Id is null || x.Action == "lock" && current.Status != "submitted" || x.Action == "reopen" && current.Status is not ("submitted" or "locked"))
            throw new OperationProblem(409, "حالة الكشف لا تسمح بهذا القرار.");
        await using (var cmd = Command(c, t, "UPDATE attendance.AttendanceSession SET Status=@status,SubmittedAtUtc=CASE WHEN @status='draft' THEN NULL ELSE SubmittedAtUtc END WHERE AttendanceSessionId=@id;", ("@status", SqlDbType.VarChar, x.Action == "lock" ? "locked" : "draft"), ("@id", SqlDbType.UniqueIdentifier, current.Id)))
            await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, "attendance." + x.Action, "attendance.AttendanceSession", current.Id.Value, new
        {
            note = x.Note,
            previous = current.Status
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id = current.Id
        };
    }
    public async Task<object> HistoryAsync(AccountSession a, Guid? requested, Guid? student, DateOnly? from, DateOnly? to, string? cursor, int offset, int limit, CancellationToken ct)
    {
        Paging(offset, limit);
        if (a.Role is not ("parent" or "principal" or "admin" or "teacher"))
            throw new OperationProblem(403, "لا تملك صلاحية سجل الحضور.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "attendance.read", ct);
        var first = from ?? scope.Today.AddDays(-30);
        var last = to ?? scope.Today;
        if (last < first || last.DayNumber - first.DayNumber > 366)
            throw new OperationProblem(400, "اختر فترة لا تتجاوز سنة.");
        // (session, enrollment) is unique per attendance row, so the order is total.
        var page = Keyset.Parse($"attendance.history|{school}|{a.Id}|{student}|{first:yyyy-MM-dd}|{last:yyyy-MM-dd}", cursor, offset, limit,
            new KeyColumn("se.SessionDate", SqlDbType.Date, true),
            new KeyColumn("se.AttendanceSessionId", SqlDbType.UniqueIdentifier, false),
            new KeyColumn("e.EnrollmentId", SqlDbType.UniqueIdentifier, false));
        var filter = a.Role == "parent" ? " AND se.Status IN('submitted','locked') AND EXISTS(SELECT 1 FROM people.StudentGuardian sg JOIN people.GuardianProfile gp ON gp.GuardianId=sg.GuardianId JOIN security.UserAccount u ON u.PersonId=gp.PersonId WHERE sg.SchoolId=e.SchoolId AND sg.StudentId=e.StudentId AND sg.Status='active' AND sg.CanViewAttendance=1 AND sg.ValidFrom<=@today AND(sg.ValidTo IS NULL OR sg.ValidTo>=@today) AND u.UserId=@u)" : a.Role == "teacher" ? " AND EXISTS(SELECT 1 FROM academic.TimetableLesson l JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=l.TeachingAssignmentId JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE u.UserId=@u AND(l.TimetableLessonId=se.TimetableLessonId OR(se.SessionType='student_day' AND ta.ClassSectionId=se.ClassSectionId AND ta.Status='active' AND l.Status='active' AND se.SessionDate BETWEEN l.EffectiveFrom AND l.EffectiveTo)))" : "";
        var sql = "FROM attendance.StudentAttendance sa JOIN attendance.AttendanceSession se ON se.AttendanceSessionId=sa.AttendanceSessionId JOIN people.StudentEnrollment e ON e.EnrollmentId=sa.EnrollmentId JOIN people.StudentProfile st ON st.StudentId=e.StudentId JOIN people.Person p ON p.PersonId=st.PersonId JOIN academic.ClassSection cl ON cl.ClassSectionId=e.ClassSectionId WHERE sa.SchoolId=@s AND se.Status<>'cancelled' AND se.SessionDate BETWEEN @from AND @to AND(@student IS NULL OR st.StudentId=@student)" + filter;
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@student", SqlDbType.UniqueIdentifier, student), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@from", SqlDbType.Date, first.ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, last.ToDateTime(TimeOnly.MinValue)), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, page.Fetch) };
        int? total = null;
        if (!page.HasCursor)
        {
            await using var count = Command(c, null, "SELECT COUNT(*) " + sql, ps);
            total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        }
        var rows = new List<Dictionary<string, object?>>();
        await using (var query = Command(c, null, "SELECT se.SessionDate AS date,se.SessionType AS sessionType,cl.Name AS className,st.StudentId AS studentId,st.StudentNumber AS code,CONCAT(p.GivenName,N' ',p.FamilyName) AS name,sa.StatusCode AS status,sa.Reason AS reason,se.Status AS sessionStatus" + page.Select + " " + sql + page.Where + page.OrderBy + "OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps.Concat(page.Parameters).ToArray()))
        await using (var r = await query.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                rows.Add(Row(r));
        var (records, nextCursor) = page.Page(rows);
        return new
        {
            records,
            total,
            offset,
            limit,
            nextCursor,
            from = first,
            to = last
        };
    }
}
