using System.Data;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.Communication;

/// <summary>
/// The single rule for who may write to whom. The recipient list, new conversations and replies all use it.
/// Admin and principal: any school member. Supervisor: principal and teaching staff.
/// Teacher: school staff, the students of their classes and those students' guardians.
/// Student: principal and own teachers. Guardian: principal and the teachers of their children.
/// </summary>
internal static class MessagingPolicy
{
    private const string Contacts = """
        WITH member AS (
            SELECT m.UserId, m.MemberType AS RoleCode, u.PersonId
            FROM security.SchoolMembership m JOIN security.UserAccount u ON u.UserId=m.UserId
            WHERE m.SchoolId=@s AND m.Status='active' AND u.Status='active'
              AND m.ValidFrom<=@today AND (m.ValidTo IS NULL OR m.ValidTo>=@today)
              AND m.MemberType IN('principal','supervisor','teacher','student','parent')
        ),
        classTeacher AS (
            SELECT SchoolId, ClassSectionId, EmployeeId FROM academic.TeachingAssignment WHERE SchoolId=@s AND Status='active'
            UNION
            SELECT SchoolId, ClassSectionId, EmployeeId FROM academic.HomeroomAssignment WHERE SchoolId=@s AND Status='active'
        ),
        taught AS (
            SELECT e.PersonId AS TeacherPerson, sp.PersonId AS StudentPerson, sp.StudentId
            FROM classTeacher ct
            JOIN people.EmployeeProfile e ON e.SchoolId=ct.SchoolId AND e.EmployeeId=ct.EmployeeId AND e.EmploymentStatus='active'
            JOIN people.StudentEnrollment se ON se.SchoolId=ct.SchoolId AND se.ClassSectionId=ct.ClassSectionId
                AND se.Status='active' AND se.StartDate<=@today AND (se.EndDate IS NULL OR se.EndDate>=@today)
            JOIN people.StudentProfile sp ON sp.SchoolId=se.SchoolId AND sp.StudentId=se.StudentId AND sp.Status='active'
        ),
        related AS (
            SELECT TeacherPerson, StudentPerson AS FamilyPerson, 'student' AS FamilyRole FROM taught
            UNION
            SELECT t.TeacherPerson, g.PersonId, 'parent'
            FROM taught t
            JOIN people.StudentGuardian sg ON sg.SchoolId=@s AND sg.StudentId=t.StudentId AND sg.Status='active'
                AND sg.ValidFrom<=@today AND (sg.ValidTo IS NULL OR sg.ValidTo>=@today)
            JOIN people.GuardianProfile g ON g.GuardianId=sg.GuardianId
        ),
        me AS (SELECT PersonId FROM security.UserAccount WHERE UserId=@u)
        SELECT m.UserId AS id,
            COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(p.GivenName,N' ',p.FamilyName))),N''),N'مستخدم المدرسة') AS name,
            MIN(m.RoleCode) AS roleCode
        FROM member m CROSS JOIN me LEFT JOIN people.Person p ON p.PersonId=m.PersonId
        WHERE m.UserId<>@u AND (
            @role IN('admin','principal')
            OR (@role IN('supervisor','teacher','student','parent') AND m.RoleCode='principal')
            OR (@role IN('supervisor','teacher') AND m.RoleCode IN('supervisor','teacher'))
            OR (@role='teacher' AND EXISTS(SELECT 1 FROM related r
                WHERE r.TeacherPerson=me.PersonId AND r.FamilyPerson=m.PersonId AND r.FamilyRole=m.RoleCode))
            OR (@role IN('student','parent') AND m.RoleCode='teacher' AND EXISTS(SELECT 1 FROM related r
                WHERE r.FamilyPerson=me.PersonId AND r.FamilyRole=@role AND r.TeacherPerson=m.PersonId)))
        GROUP BY m.UserId, p.GivenName, p.FamilyName
        ORDER BY roleCode, name;
        """;

    public static async Task<List<Dictionary<string, object?>>> Recipients(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, DateOnly today, CancellationToken ct)
    {
        await using var cmd = Command(c, t, Contacts,
            ("@s", SqlDbType.UniqueIdentifier, school),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@role", SqlDbType.VarChar, a.Role),
            ("@today", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue)));
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        var rows = new List<Dictionary<string, object?>>();
        while (await reader.ReadAsync(ct))
            rows.Add(Row(reader));
        return rows;
    }

    public static async Task RequireParticipants(SqlConnection c, SqlTransaction t, AccountSession a, Guid school, DateOnly today, IReadOnlyCollection<Guid> others, CancellationToken ct)
    {
        if (others.Count == 0)
            throw new OperationProblem(400, "اختر مستلمًا واحدًا على الأقل غيرك.");
        var allowed = (await Recipients(c, t, a, school, today, ct)).Select(row => (Guid)row["id"]!).ToHashSet();
        if (!others.All(allowed.Contains))
            throw new OperationProblem(403, "لا يمكنك مراسلة أحد المستلمين المحددين. اختر من قائمة جهات الاتصال المتاحة لك.");
    }

    /// <summary>
    /// A reply needs membership and a relationship that is still valid: the creator may continue only with people
    /// they may write to, and everyone else only while they may write to the creator (or the creator is a global admin).
    /// </summary>
    public static async Task RequireReply(SqlConnection c, SqlTransaction t, AccountSession a, Guid school, DateOnly today, Guid conversation, CancellationToken ct)
    {
        var members = new List<(Guid User, bool Creator, bool Current, bool GlobalAdmin)>();
        await using (var cmd = Command(c, t, """
            SELECT cm.UserId,
                CONVERT(bit,CASE WHEN cv.CreatedByUserId=cm.UserId THEN 1 ELSE 0 END),
                CONVERT(bit,CASE WHEN u.Status='active' AND EXISTS(SELECT 1 FROM security.SchoolMembership m
                    WHERE m.SchoolId=cm.SchoolId AND m.UserId=cm.UserId AND m.Status='active'
                      AND m.ValidFrom<=@today AND (m.ValidTo IS NULL OR m.ValidTo>=@today)) THEN 1 ELSE 0 END),
                CONVERT(bit,CASE WHEN u.Status='active' AND EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId
                    WHERE ur.UserId=cm.UserId AND ur.Status='active' AND r.Code='admin' AND ur.SchoolId IS NULL AND ur.OrganizationId IS NULL
                      AND ur.ValidFrom<=SYSUTCDATETIME() AND (ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())) THEN 1 ELSE 0 END)
            FROM learning.ConversationMember cm
            JOIN learning.Conversation cv ON cv.SchoolId=cm.SchoolId AND cv.ConversationId=cm.ConversationId
            JOIN security.UserAccount u ON u.UserId=cm.UserId
            WHERE cm.SchoolId=@s AND cm.ConversationId=@id AND cm.LeftAtUtc IS NULL;
            """,
            ("@s", SqlDbType.UniqueIdentifier, school),
            ("@id", SqlDbType.UniqueIdentifier, conversation),
            ("@today", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue))))
        await using (var reader = await cmd.ExecuteReaderAsync(ct))
            while (await reader.ReadAsync(ct))
                members.Add((reader.GetGuid(0), reader.GetBoolean(1), reader.GetBoolean(2), reader.GetBoolean(3)));

        if (!members.Any(m => m.User == a.Id))
            throw new OperationProblem(403, "لا يمكنك إرسال رسائل في محادثة لست عضواً فيها.");
        if (a.Role == "admin")
            return;
        var isCreator = members.Any(m => m.User == a.Id && m.Creator);
        if (!isCreator && members.Any(m => m.Creator && m.GlobalAdmin))
            return;
        var counterparts = members
            .Where(m => m.User != a.Id && (isCreator ? !m.GlobalAdmin : m.Creator && m.Current))
            .Select(m => m.User).ToList();
        if (counterparts.Count == 0)
            throw new OperationProblem(403, "هذه المحادثة لم تعد متاحة للرد.");
        await RequireParticipants(c, t, a, school, today, counterparts, ct);
    }
}
