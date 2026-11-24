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
    // The caller's own reach is worked out once (a teacher: the students of their classes and those students'
    // guardians; a student or guardian: the teachers of their own classes). Building every teacher-family pair
    // of the school and testing it for each member took seconds in a school of several hundred students.
    private const string Contacts = """
        DECLARE @me uniqueidentifier=(SELECT PersonId FROM security.UserAccount WHERE UserId=@u);
        DECLARE @reach table(PersonId uniqueidentifier NOT NULL, RoleCode varchar(20) NOT NULL, PRIMARY KEY(PersonId,RoleCode));
        DECLARE @sections table(ClassSectionId uniqueidentifier PRIMARY KEY);
        IF @role='teacher'
        BEGIN
            INSERT @sections
            SELECT ClassSectionId FROM academic.TeachingAssignment x JOIN people.EmployeeProfile e ON e.SchoolId=x.SchoolId AND e.EmployeeId=x.EmployeeId
            WHERE x.SchoolId=@s AND x.Status='active' AND e.PersonId=@me AND e.EmploymentStatus='active'
            UNION
            SELECT ClassSectionId FROM academic.HomeroomAssignment x JOIN people.EmployeeProfile e ON e.SchoolId=x.SchoolId AND e.EmployeeId=x.EmployeeId
            WHERE x.SchoolId=@s AND x.Status='active' AND e.PersonId=@me AND e.EmploymentStatus='active';
            WITH taught AS (
                SELECT sp.PersonId, sp.StudentId FROM @sections c
                JOIN people.StudentEnrollment se ON se.SchoolId=@s AND se.ClassSectionId=c.ClassSectionId
                    AND se.Status='active' AND se.StartDate<=@today AND (se.EndDate IS NULL OR se.EndDate>=@today)
                JOIN people.StudentProfile sp ON sp.SchoolId=se.SchoolId AND sp.StudentId=se.StudentId AND sp.Status='active')
            INSERT @reach
            SELECT PersonId, 'student' FROM taught
            UNION
            SELECT g.PersonId, 'parent' FROM taught t
            JOIN people.StudentGuardian sg ON sg.SchoolId=@s AND sg.StudentId=t.StudentId AND sg.Status='active'
                AND sg.ValidFrom<=@today AND (sg.ValidTo IS NULL OR sg.ValidTo>=@today)
            JOIN people.GuardianProfile g ON g.GuardianId=sg.GuardianId;
        END;
        IF @role IN('student','parent')
        BEGIN
            WITH mine AS (
                SELECT sp.StudentId FROM people.StudentProfile sp WHERE @role='student' AND sp.SchoolId=@s AND sp.PersonId=@me AND sp.Status='active'
                UNION
                SELECT sp.StudentId FROM people.GuardianProfile g
                JOIN people.StudentGuardian sg ON sg.GuardianId=g.GuardianId AND sg.SchoolId=@s AND sg.Status='active'
                    AND sg.ValidFrom<=@today AND (sg.ValidTo IS NULL OR sg.ValidTo>=@today)
                JOIN people.StudentProfile sp ON sp.SchoolId=sg.SchoolId AND sp.StudentId=sg.StudentId AND sp.Status='active'
                WHERE @role='parent' AND g.PersonId=@me),
            classes AS (
                SELECT DISTINCT se.ClassSectionId FROM mine JOIN people.StudentEnrollment se ON se.SchoolId=@s AND se.StudentId=mine.StudentId
                    AND se.Status='active' AND se.StartDate<=@today AND (se.EndDate IS NULL OR se.EndDate>=@today)),
            classTeacher AS (
                SELECT x.EmployeeId FROM academic.TeachingAssignment x JOIN classes c ON c.ClassSectionId=x.ClassSectionId WHERE x.SchoolId=@s AND x.Status='active'
                UNION
                SELECT x.EmployeeId FROM academic.HomeroomAssignment x JOIN classes c ON c.ClassSectionId=x.ClassSectionId WHERE x.SchoolId=@s AND x.Status='active')
            INSERT @reach
            SELECT DISTINCT e.PersonId, 'teacher' FROM classTeacher ct
            JOIN people.EmployeeProfile e ON e.SchoolId=@s AND e.EmployeeId=ct.EmployeeId AND e.EmploymentStatus='active';
        END;
        WITH member AS (
            SELECT m.UserId, m.MemberType AS RoleCode, u.PersonId
            FROM security.SchoolMembership m JOIN security.UserAccount u ON u.UserId=m.UserId
            WHERE m.SchoolId=@s AND m.Status='active' AND u.Status='active'
              AND m.ValidFrom<=@today AND (m.ValidTo IS NULL OR m.ValidTo>=@today)
              AND m.MemberType IN('principal','supervisor','teacher','student','parent')
        )
        SELECT m.UserId AS id,
            COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(p.GivenName,N' ',p.FamilyName))),N''),N'مستخدم المدرسة') AS name,
            MIN(m.RoleCode) AS roleCode
        FROM member m LEFT JOIN people.Person p ON p.PersonId=m.PersonId
        WHERE m.UserId<>@u AND (
            @role IN('admin','principal')
            OR (@role IN('supervisor','teacher','student','parent') AND m.RoleCode='principal')
            OR (@role IN('supervisor','teacher') AND m.RoleCode IN('supervisor','teacher'))
            OR (@role IN('teacher','student','parent') AND EXISTS(SELECT 1 FROM @reach r WHERE r.PersonId=m.PersonId AND r.RoleCode=m.RoleCode)))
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
