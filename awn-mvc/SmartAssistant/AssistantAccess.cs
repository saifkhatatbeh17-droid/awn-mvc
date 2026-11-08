using System.Data;
using awn_mvc.Authentication;
using Microsoft.Data.SqlClient;
namespace awn_mvc.SmartAssistant;

public sealed class SqlAssistantAccess(SqlAccountStore accounts) : IAssistantAccess
{
    public async Task<AssistantAccess> Check(AccountSession actor, CancellationToken ct)
    {
        if (actor.Role is not ("student" or "principal" or "supervisor" or "parent" or "teacher") || actor.SchoolId is null)
            return new(false, "هذا المساعد غير متاح لهذا الحساب.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var cmd = new SqlCommand("""
            SELECT COUNT(*) FROM security.SchoolMembership m
            WHERE m.UserId=@u AND m.SchoolId=@s AND m.MemberType=@role AND m.Status='active'
              AND CONVERT(date,SYSUTCDATETIME()) BETWEEN m.ValidFrom AND COALESCE(m.ValidTo,'99991231');
            """, c);
        cmd.Parameters.Add("@u", SqlDbType.UniqueIdentifier).Value = actor.Id;
        cmd.Parameters.Add("@s", SqlDbType.UniqueIdentifier).Value = actor.SchoolId;
        cmd.Parameters.Add("@role", SqlDbType.VarChar, 40).Value = actor.Role;
        if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) == 0)
            return new(false, "يلزم حساب فعال مرتبط بالمدرسة.");
        if (actor.Role != "student") return new(true, null);
        // Enforced across all tabs, even before starting an attempt or after submitting early.
        cmd.CommandText = """
            SELECT MAX(CASE WHEN e.OpensAtUtc<=SYSUTCDATETIME() THEN 1 ELSE 0 END),
                MIN(CASE WHEN e.OpensAtUtc>SYSUTCDATETIME() THEN e.OpensAtUtc END)
            FROM assessment.Exam e
            JOIN academic.TeachingAssignment ta ON ta.SchoolId=e.SchoolId AND ta.TeachingAssignmentId=e.TeachingAssignmentId
            JOIN people.StudentEnrollment en ON en.SchoolId=ta.SchoolId AND en.ClassSectionId=ta.ClassSectionId AND en.SchoolYearId=ta.SchoolYearId
            JOIN people.StudentProfile st ON st.SchoolId=en.SchoolId AND st.StudentId=en.StudentId
            JOIN security.UserAccount u ON u.PersonId=st.PersonId
            WHERE e.SchoolId=@s AND u.UserId=@u AND e.Status='published' AND e.ClosesAtUtc>SYSUTCDATETIME()
              AND en.Status<>'cancelled' AND e.OpensOnSchoolDate BETWEEN en.StartDate AND COALESCE(en.EndDate,'99991231');
            """;
        await using var r = await cmd.ExecuteReaderAsync(ct);
        await r.ReadAsync(ct);
        var active = !r.IsDBNull(0) && r.GetInt32(0) == 1;
        var next = r.IsDBNull(1) ? (DateTime?)null : DateTime.SpecifyKind(r.GetDateTime(1), DateTimeKind.Utc);
        return active ? new(false, "عونك غير متاح أثناء وقت الاختبار.", next) : new(true, null, next);
    }
}
