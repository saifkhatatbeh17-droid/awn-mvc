using System.Data;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Assessment;

public sealed partial class ExamService
{
    // Called in the publication transaction: no notice can outlive a failed publish.
    private static async Task<int> NotifyExamAudience(SqlConnection c, SqlTransaction t,
        Guid school, Guid exam, DateOnly today, CancellationToken ct)
    {
        var details = await Rows(c, t, """
            SELECT e.Title AS title,e.OpensAtUtc AS opensAt,e.DurationMinutes AS duration,
                su.Name AS subjectName,s.TimeZoneId AS zone
            FROM assessment.Exam e
            JOIN academic.TeachingAssignment ta ON ta.SchoolId=e.SchoolId AND ta.TeachingAssignmentId=e.TeachingAssignmentId
            JOIN academic.Subject su ON su.SchoolId=ta.SchoolId AND su.SubjectId=ta.SubjectId
            JOIN core.School s ON s.SchoolId=e.SchoolId
            WHERE e.SchoolId=@s AND e.ExamId=@id AND e.Status='published';
            """, ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, exam));
        var item = details.Single();
        var local = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind((DateTime)item["opensAt"]!, DateTimeKind.Utc),
            TimeZoneInfo.FindSystemTimeZoneById((string)item["zone"]!));
        var body = $"اختبار في مادة {item["subjectName"]}: {item["title"]}. الموعد {local:yyyy-MM-dd} الساعة {local:HH:mm} بتوقيت المدرسة، والمدة {item["duration"]} دقيقة. أسئلة الاختبار متاحة للطالب في موعده فقط.";
        await using var cmd = Command(c, t, """
            WITH roster AS (
                SELECT DISTINCT st.StudentId,st.PersonId,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS studentName
                FROM assessment.Exam e
                JOIN academic.TeachingAssignment ta ON ta.SchoolId=e.SchoolId AND ta.TeachingAssignmentId=e.TeachingAssignmentId
                JOIN people.StudentEnrollment en ON en.SchoolId=ta.SchoolId AND en.ClassSectionId=ta.ClassSectionId AND en.SchoolYearId=ta.SchoolYearId
                JOIN people.StudentProfile st ON st.SchoolId=en.SchoolId AND st.StudentId=en.StudentId
                JOIN people.Person p ON p.PersonId=st.PersonId
                WHERE e.SchoolId=@s AND e.ExamId=@id AND e.Status='published' AND en.Status<>'cancelled'
                    AND e.OpensOnSchoolDate BETWEEN en.StartDate AND COALESCE(en.EndDate,'99991231')
            ), audience AS (
                SELECT u.UserId,r.StudentId,r.studentName,'student' AS roleCode
                FROM roster r JOIN security.UserAccount u ON u.PersonId=r.PersonId AND u.Status='active'
                UNION
                SELECT u.UserId,r.StudentId,r.studentName,'parent'
                FROM roster r
                JOIN people.StudentGuardian sg ON sg.SchoolId=@s AND sg.StudentId=r.StudentId AND sg.Status='active'
                    AND @today BETWEEN sg.ValidFrom AND COALESCE(sg.ValidTo,'99991231')
                JOIN people.GuardianProfile gp ON gp.GuardianId=sg.GuardianId
                JOIN security.UserAccount u ON u.PersonId=gp.PersonId AND u.Status='active'
            )
            INSERT learning.Notification(SchoolId,RecipientUserId,Title,Body)
            SELECT DISTINCT @s,a.UserId,@title,CONCAT(N'للطالب/ة ',a.studentName,N': ',@body)
            FROM audience a
            WHERE EXISTS (
                SELECT 1 FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId
                WHERE ur.UserId=a.UserId AND ur.SchoolId=@s AND r.Code=a.roleCode AND ur.Status='active'
                    AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME()))
              AND EXISTS (
                SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=a.UserId AND m.SchoolId=@s
                    AND m.MemberType=a.roleCode AND m.Status='active'
                    AND @today BETWEEN m.ValidFrom AND COALESCE(m.ValidTo,'99991231'));
            """, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, exam),
            ("@today", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue)),
            ("@title", SqlDbType.NVarChar, "اختبار قادم · " + item["subjectName"]), ("@body", SqlDbType.NVarChar, body));
        return await cmd.ExecuteNonQueryAsync(ct);
    }
}
