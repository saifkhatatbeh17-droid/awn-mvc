using System.Data;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Attendance;

public sealed partial class AttendanceService
{
    private const string LatestMorningMarks = """
        WITH marks AS (
            SELECT e.StudentId, e.ClassSectionId, sa.StatusCode,
                ROW_NUMBER() OVER (PARTITION BY e.StudentId
                    ORDER BY se.SubmittedAtUtc DESC, se.AttendanceSessionId DESC, e.EnrollmentId DESC) AS n
            FROM attendance.StudentAttendance sa
            JOIN attendance.AttendanceSession se ON se.SchoolId=sa.SchoolId AND se.AttendanceSessionId=sa.AttendanceSessionId
            JOIN people.StudentEnrollment e ON e.SchoolId=sa.SchoolId AND e.EnrollmentId=sa.EnrollmentId
            WHERE sa.SchoolId=@s AND se.SessionDate=@d AND se.SessionType='student_day'
                AND se.Status IN ('submitted','locked') AND e.Status<>'cancelled'
                AND @d BETWEEN e.StartDate AND COALESCE(e.EndDate,'99991231')
        )
        """;

    public async Task<object> AbsencesAsync(AccountSession a, DateOnly? requestedDate, CancellationToken ct)
    {
        if (a.Role != "principal")
            throw new OperationProblem(403, "كشف الغياب متاح لمدير المدرسة.");
        var school = School(a, null);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "attendance.approve", ct);
        var date = requestedDate ?? scope.Today;
        await using var cmd = Command(c, null, LatestMorningMarks + """

            SELECT g.GradeLevelId AS gradeId, g.Name AS gradeName, cl.ClassSectionId AS classId,
                cl.Name AS className, CONCAT(p.GivenName,N' ',p.FamilyName) AS studentName
            FROM marks
            JOIN academic.ClassSection cl ON cl.SchoolId=@s AND cl.ClassSectionId=marks.ClassSectionId
            JOIN academic.GradeLevel g ON g.SchoolId=cl.SchoolId AND g.GradeLevelId=cl.GradeLevelId
            JOIN people.StudentProfile st ON st.SchoolId=@s AND st.StudentId=marks.StudentId
            JOIN people.Person p ON p.PersonId=st.PersonId
            WHERE marks.n=1 AND marks.StatusCode='absent'
            ORDER BY g.SortOrder, g.Name, cl.Name, cl.ClassSectionId, studentName, marks.StudentId;
            """, ("@s", SqlDbType.UniqueIdentifier, school), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue)));
        var records = new List<object>();
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            records.Add(Row(reader));
        return new { date, records };
    }

    public async Task<object> SummaryAsync(AccountSession a, Guid? requested, DateOnly? requestedDate, CancellationToken ct)
    {
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "attendance.approve", ct);
        var date = requestedDate ?? scope.Today;
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue)) };
        int studentTotal, staffTotal, approvedLeave;
        await using (var cmd = Command(c, null, "SELECT COUNT(DISTINCT StudentId) FROM people.StudentEnrollment WHERE SchoolId=@s AND Status<>'cancelled' AND @d BETWEEN StartDate AND COALESCE(EndDate,'99991231');", ps))
            studentTotal = Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
        var student = new Dictionary<string, int> { { "present", 0 }, { "absent", 0 }, { "late", 0 }, { "excused", 0 }, { "left_early", 0 } };
        await using (var cmd = Command(c, null, LatestMorningMarks + " SELECT StatusCode,COUNT(*) FROM marks WHERE n=1 GROUP BY StatusCode;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                student[r.GetString(0)] = r.GetInt32(1);
        const string employees = "FROM people.EmployeeProfile e WHERE e.SchoolId=@s AND e.EmploymentStatus<>'archived' AND(e.HireDate IS NULL OR e.HireDate<=@d) AND(e.TerminationDate IS NULL OR e.TerminationDate>=@d)";
        await using (var cmd = Command(c, null, "SELECT COUNT(*) " + employees, ps))
            staffTotal = Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
        await using (var cmd = Command(c, null, "SELECT COUNT(*) " + employees + " AND EXISTS(SELECT 1 FROM attendance.LeaveRequest lr WHERE lr.EmployeeId=e.EmployeeId AND lr.SchoolId=e.SchoolId AND lr.Status='approved' AND @d BETWEEN lr.StartDate AND lr.EndDate AND lr.StartTimeLocal IS NULL);", ps))
            approvedLeave = Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
        var staff = new Dictionary<string, int> { { "present", 0 }, { "absent", 0 }, { "late", 0 }, { "excused", 0 }, { "on_leave", 0 } };
        await using (var cmd = Command(c, null, "SELECT at.StatusCode,COUNT(*) FROM attendance.EmployeeAttendance at JOIN people.EmployeeProfile e ON e.EmployeeId=at.EmployeeId WHERE at.SchoolId=@s AND at.WorkDate=@d AND at.ShiftCode=N'default' AND e.EmploymentStatus<>'archived' AND(e.HireDate IS NULL OR e.HireDate<=@d) AND(e.TerminationDate IS NULL OR e.TerminationDate>=@d) GROUP BY at.StatusCode;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                staff[r.GetString(0)] = r.GetInt32(1);
        return new
        {
            date,
            students = new
            {
                total = studentTotal,
                recorded = student.Values.Sum(),
                unrecorded = Math.Max(0, studentTotal - student.Values.Sum()),
                states = student
            },
            staff = new
            {
                total = staffTotal,
                recorded = staff.Values.Sum(),
                unrecorded = Math.Max(0, staffTotal - staff.Values.Sum()),
                approvedFullDayLeave = approvedLeave,
                states = staff
            },
            basis = "الطلاب: آخر كشف صباحي مرسل لكل طالب. الموظفون: السجل اليدوي لليوم. غير المسجل لا يحتسب غيابًا."
        };
    }
}
