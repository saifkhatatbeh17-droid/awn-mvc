using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.Communication;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CircularAudienceInput(
    [Required, StringLength(20)] string AudienceType, // role, grade, class, school
    Guid? GradeLevelId,
    Guid? ClassSectionId,
    short? RoleId
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CircularInput(
    Guid? Id,
    [Required, StringLength(300)] string Title,
    [Required, StringLength(10000)] string Body,
    [Required] DateOnly ExpiresOn,
    List<CircularAudienceInput>? Audiences, string EventKind = "notice", DateTimeOffset? EventStartsAt = null, DateTimeOffset? EventEndsAt = null, string? EventLocation = null
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SlotInput(
    Guid? EmployeeId,
    [Required] DateTime StartsAtUtc,
    [Required] DateTime EndsAtUtc
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AppointmentInput(
    [Required] Guid OfficeHourSlotId,
    [Required] Guid StudentId,
    [Required, StringLength(1000)] string Reason
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AppointmentDecisionInput(
    [Required, StringLength(20)] string Action, // booked, completed, cancelled, no_show
    [StringLength(1000)] string? Note, string? Revision = null, Guid? ProposedSlotId = null
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ConversationInput(
    [Required, StringLength(250)] string Subject,
    [Required, MinLength(1)] List<Guid> ParticipantUserIds,
    [Required, StringLength(4000)] string InitialMessage
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record MessageInput(
    [Required, StringLength(4000)] string Body,
    Guid? AttachmentFileId
);

public sealed partial class CommunicationService(SqlAccountStore accounts)
{
    private static Guid School(AccountSession a, Guid? requested) => OperationalSchool(a, requested);
    private static async Task<List<Dictionary<string, object?>>> QueryRows(
        SqlConnection c,
        SqlTransaction? t,
        string sql,
        CancellationToken ct,
        params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        var list = new List<Dictionary<string, object?>>();
        while (await rd.ReadAsync(ct))
        {
            var row = Row(rd);
            foreach (var k in row.Keys.ToArray())
            {
                if (row[k] is DateTime d)
                {
                    row[k] = DateTime.SpecifyKind(d, DateTimeKind.Utc);
                }
            }
            list.Add(row);
        }
        return list;
    }

    private static async Task ExecCommand(
        SqlConnection c,
        SqlTransaction? t,
        string sql,
        CancellationToken ct,
        params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    // =========================================================================
    // 1. Circulars (التعاميم المدرسية)
    // =========================================================================

    // The principal manages circulars. An admin does only with circulars.manage: a department admin (070)
    // reads published circulars for its audience, like any member of staff.
    private static async Task<bool> CircularManager(SqlConnection c, SqlTransaction? t, AccountSession a, CancellationToken ct) =>
        a.Role == "principal" || a.Role == "admin" && await awn_mvc.AccountManagement.SqlPermissionGate.AllowsAsync(c, t, a, "circulars.manage", ct);

    private const string NonManagerCircularAudiencePredicate =
        "AND (NOT EXISTS (SELECT 1 FROM learning.CircularAudience ca WHERE ca.SchoolId = c.SchoolId AND ca.CircularId = c.CircularId) " +
        "OR EXISTS (SELECT 1 FROM learning.CircularAudience ca WHERE ca.SchoolId = c.SchoolId AND ca.CircularId = c.CircularId AND ( " +
        "ca.AudienceType IN ('all_school','school') " +
        "OR (ca.AudienceType = 'role' AND ca.RoleId IN (SELECT r.RoleId FROM security.Role r WHERE r.Code = @role)) " +
        "OR (ca.AudienceType IN ('grade', 'class') AND ( " +
        "EXISTS (SELECT 1 FROM security.UserAccount ua JOIN people.StudentProfile sp ON sp.PersonId = ua.PersonId AND sp.SchoolId = c.SchoolId JOIN people.StudentEnrollment se ON se.SchoolId = sp.SchoolId AND se.StudentId = sp.StudentId AND se.Status = 'active' AND se.StartDate <= @today AND (se.EndDate IS NULL OR se.EndDate >= @today) JOIN academic.ClassSection cs ON cs.SchoolId = se.SchoolId AND cs.ClassSectionId = se.ClassSectionId WHERE ua.UserId = @u AND ((ca.AudienceType = 'class' AND ca.ClassSectionId = se.ClassSectionId) OR (ca.AudienceType = 'grade' AND ca.GradeLevelId = cs.GradeLevelId))) " +
        "OR EXISTS (SELECT 1 FROM security.UserAccount ua JOIN people.GuardianProfile gp ON gp.PersonId = ua.PersonId JOIN people.StudentGuardian sg ON sg.GuardianId = gp.GuardianId AND sg.SchoolId = c.SchoolId AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today) JOIN people.StudentEnrollment se ON se.SchoolId = sg.SchoolId AND se.StudentId = sg.StudentId AND se.Status = 'active' AND se.StartDate <= @today AND (se.EndDate IS NULL OR se.EndDate >= @today) JOIN academic.ClassSection cs ON cs.SchoolId = se.SchoolId AND cs.ClassSectionId = se.ClassSectionId WHERE ua.UserId = @u AND ((ca.AudienceType = 'class' AND ca.ClassSectionId = se.ClassSectionId) OR (ca.AudienceType = 'grade' AND ca.GradeLevelId = cs.GradeLevelId))) " +
        "OR EXISTS (SELECT 1 FROM security.UserAccount ua JOIN people.EmployeeProfile ep ON ep.PersonId = ua.PersonId AND ep.SchoolId = c.SchoolId JOIN academic.TeachingAssignment ta ON ta.SchoolId = ep.SchoolId AND ta.EmployeeId = ep.EmployeeId AND ta.Status = 'active' JOIN academic.ClassSection cs ON cs.SchoolId = ta.SchoolId AND cs.ClassSectionId = ta.ClassSectionId WHERE ua.UserId = @u AND ((ca.AudienceType = 'class' AND ca.ClassSectionId = ta.ClassSectionId) OR (ca.AudienceType = 'grade' AND ca.GradeLevelId = cs.GradeLevelId))) " +
        ")) " +
        "))) ";

    public async Task<object> GetCirculars(
        AccountSession a,
        Guid school,
        string? status,
        string? cursor,
        int offset,
        int limit,
        CancellationToken ct)
    {
        var schoolId = School(a, school);
        // Drafts have no PublishedAtUtc; they sort last, exactly as NULL does under DESC.
        var page = Keyset.Parse($"comm.circulars|{schoolId}|{a.Id}|{status}", cursor, offset, limit,
            new KeyColumn("ISNULL(c.PublishedAtUtc, CONVERT(datetime2, '0001-01-01'))", SqlDbType.DateTime2, true),
            new KeyColumn("c.CreatedAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("c.CircularId", SqlDbType.UniqueIdentifier, true));
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, schoolId, "circulars.read", ct);

        string filter;
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@role", SqlDbType.VarChar, a.Role),
            ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)),
            ("@off", SqlDbType.Int, offset),
            ("@lim", SqlDbType.Int, page.Fetch)
        };

        if (await CircularManager(c, null, a, ct))
        {
            filter = "WHERE c.SchoolId = @s ";
            if (!string.IsNullOrWhiteSpace(status))
            {
                filter += " AND c.Status = @st ";
                ps.Add(("@st", SqlDbType.VarChar, status));
            }
        }
        else
        {
            // For non-managers: only published, non-expired circulars matching audience eligibility
            filter = "WHERE c.SchoolId = @s AND c.Status = 'published' AND (c.ExpiresOn IS NULL OR c.ExpiresOn >= @today) " + NonManagerCircularAudiencePredicate;
        }

        object? total = page.HasCursor ? null : (await QueryRows(c, null, $"SELECT COUNT(*) AS n FROM learning.Circular c {filter};", ct, ps.ToArray()))[0]["n"];

        var sql =
            "SELECT c.CircularId AS id, c.Title AS title, c.Body AS body,c.EventKind AS eventKind,c.EventStartsAtUtc AS eventStartsAt,c.EventEndsAtUtc AS eventEndsAt,c.EventLocation AS eventLocation, c.Status AS status, c.VersionNo AS version, " +
            "c.PublishedAtUtc AS publishedAt, c.ExpiresOn AS expiresOn, c.CreatedAtUtc AS createdAt, " +
            "u.Username AS createdBy, " +
            "CASE WHEN EXISTS (SELECT 1 FROM learning.CircularAcknowledgement ack WHERE ack.SchoolId = c.SchoolId AND ack.CircularId = c.CircularId AND ack.UserId = @u) THEN 1 ELSE 0 END AS isAcknowledged, " +
            "(SELECT COUNT(*) FROM learning.CircularAcknowledgement ack WHERE ack.SchoolId = c.SchoolId AND ack.CircularId = c.CircularId) AS ackCount" + page.Select + " " +
            "FROM learning.Circular c " +
            "LEFT JOIN security.UserAccount u ON u.UserId = c.CreatedByUserId " +
            filter + page.Where +
            page.OrderBy +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;";

        var (records, nextCursor) = page.Page(await QueryRows(c, null, sql, ct, ps.Concat(page.Parameters).ToArray()));

        return new
        {
            records,
            total,
            offset,
            limit,
            nextCursor
        };
    }

    public async Task<object> GetCircular(AccountSession a, Guid school, Guid circularId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, schoolId, "circulars.read", ct);

        var extraPredicate = await CircularManager(c, null, a, ct)
            ? ""
            : "AND c.Status = 'published' AND (c.ExpiresOn IS NULL OR c.ExpiresOn >= @today) " + NonManagerCircularAudiencePredicate;

        var list = await QueryRows(
            c, null,
            "SELECT c.CircularId AS id, c.Title AS title, c.Body AS body,c.EventKind AS eventKind,c.EventStartsAtUtc AS eventStartsAt,c.EventEndsAtUtc AS eventEndsAt,c.EventLocation AS eventLocation, c.Status AS status, c.VersionNo AS version, " +
            "c.PublishedAtUtc AS publishedAt, c.ExpiresOn AS expiresOn, c.CreatedAtUtc AS createdAt, " +
            "c.RowVersion AS revision, u.Username AS createdBy, " +
            "CASE WHEN EXISTS (SELECT 1 FROM learning.CircularAcknowledgement ack WHERE ack.SchoolId = c.SchoolId AND ack.CircularId = c.CircularId AND ack.UserId = @u) THEN 1 ELSE 0 END AS isAcknowledged, " +
            "(SELECT COUNT(*) FROM learning.CircularAcknowledgement ack WHERE ack.SchoolId = c.SchoolId AND ack.CircularId = c.CircularId) AS ackCount " +
            "FROM learning.Circular c " +
            "LEFT JOIN security.UserAccount u ON u.UserId = c.CreatedByUserId " +
            "WHERE c.SchoolId = @s AND c.CircularId = @id " + extraPredicate + ";",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@role", SqlDbType.VarChar, a.Role),
            ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)),
            ("@id", SqlDbType.UniqueIdentifier, circularId));

        if (list.Count == 0)
        {
            throw new OperationProblem(404, "التعميم غير موجود أو غير متاح.");
        }

        var audiences = await QueryRows(
            c, null,
            "SELECT CircularAudienceId AS id, AudienceType AS audienceType, GradeLevelId AS gradeLevelId, ClassSectionId AS classSectionId, RoleId AS roleId " +
            "FROM learning.CircularAudience WHERE SchoolId = @s AND CircularId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, circularId));

        return new
        {
            item = list[0],
            audiences
        };
    }

    public async Task<object> GetCircularAudienceOptions(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "circulars.manage", ct);
        var roles = await QueryRows(c, null,
            "SELECT RoleId AS id,Code AS code,Name AS name FROM security.Role ORDER BY Name,RoleId;", ct);
        return new { roles };
    }

    public async Task<object> SaveCircular(AccountSession a, Guid school, CircularInput x, CancellationToken ct)
    {
        if(x.EventKind is not ("notice" or "meeting" or "parent_meeting" or "initiative") || x.EventLocation?.Length>250 || x.EventKind!="notice" && (x.EventStartsAt is null || x.EventEndsAt is null || x.EventEndsAt<=x.EventStartsAt || string.IsNullOrWhiteSpace(x.EventLocation)))
            throw new OperationProblem(400,"حدد نوع الفعالية وموعد بدايتها ونهايتها ومكانها.");
        var schoolId = School(a, school);
        Text(x.Title, 300, "عنوان التعميم");
        Text(x.Body, 10000, "نص التعميم");
        foreach (var audience in x.Audiences ?? [])
        {
            if (audience.AudienceType is not ("all_school" or "school" or "role" or "grade" or "class"))
                throw new OperationProblem(400, "اختر فئة مستهدفة صحيحة للتعميم.");
            if (audience.AudienceType == "role" && (audience.RoleId is null or <= 0))
                throw new OperationProblem(400, "اختر الدور المستهدف للتعميم.");
            if (audience.AudienceType != "role" && audience.RoleId is not null)
                throw new OperationProblem(400, "الدور المستهدف لا ينطبق على هذه الفئة.");
            if (audience.AudienceType == "grade" && (audience.GradeLevelId is null || audience.GradeLevelId == Guid.Empty))
                throw new OperationProblem(400, "اختر المرحلة أو الصف المستهدف.");
            if (audience.AudienceType == "class" && (audience.ClassSectionId is null || audience.ClassSectionId == Guid.Empty))
                throw new OperationProblem(400, "اختر الشعبة المستهدفة.");
        }

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "circulars.manage", ct);

        if (x.ExpiresOn < scope.Today)
        {
            throw new OperationProblem(400, "تاريخ انتهاء التعميم يجب ألا يكون في الماضي.");
        }

        if(x.EventKind!="notice"){
            var localEnd=TimeZoneInfo.ConvertTimeFromUtc(x.EventEndsAt!.Value.UtcDateTime,TimeZoneInfo.FindSystemTimeZoneById(await SchoolZone(c,t,schoolId,ct)));
            if(DateOnly.FromDateTime(localEnd)>x.ExpiresOn)throw new OperationProblem(400,"يجب ألا تنتهي صلاحية التعميم قبل يوم انتهاء الفعالية.");
        }
        Guid circularId;
        if (x.Id.HasValue && x.Id.Value != Guid.Empty)
        {
            circularId = x.Id.Value;
            var existing = await QueryRows(
                c, t,
                "SELECT Status FROM learning.Circular WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND CircularId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, circularId));

            if (existing.Count == 0)
            {
                throw new OperationProblem(404, "التعميم غير موجود.");
            }

            var st = (string)existing[0]["Status"]!;
            if (st != "draft")
            {
                throw new OperationProblem(409, "لا يمكن تعديل تعميم منشور أو مؤرشف. أنشئ تعميماً جديداً أو نسخة جديدة.");
            }

            await ExecCommand(
                c, t,
                "UPDATE learning.Circular SET Title = @title, Body = @body, ExpiresOn = @exp WHERE SchoolId = @s AND CircularId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, circularId),
                ("@title", SqlDbType.NVarChar, x.Title.Trim()),
                ("@body", SqlDbType.NVarChar, x.Body.Trim()),
                ("@exp", SqlDbType.Date, x.ExpiresOn.ToDateTime(TimeOnly.MinValue)));

            await ExecCommand(c, t, "DELETE learning.CircularAudience WHERE SchoolId = @s AND CircularId = @id;", ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@id", SqlDbType.UniqueIdentifier, circularId));
        }
        else
        {
            circularId = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT learning.Circular (CircularId, SchoolId, Title, Body, VersionNo, Status, CreatedByUserId, ExpiresOn) " +
                "VALUES (@id, @s, @title, @body, 1, 'draft', @u, @exp);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, circularId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@title", SqlDbType.NVarChar, x.Title.Trim()),
                ("@body", SqlDbType.NVarChar, x.Body.Trim()),
                ("@u", SqlDbType.UniqueIdentifier, a.Id),
                ("@exp", SqlDbType.Date, x.ExpiresOn.ToDateTime(TimeOnly.MinValue)));
        }

        if (x.Audiences is not null)
        {
            foreach (var aud in x.Audiences)
            {
                await ExecCommand(
                    c, t,
                    "INSERT learning.CircularAudience (CircularAudienceId, SchoolId, CircularId, AudienceType, GradeLevelId, ClassSectionId, RoleId) " +
                    "VALUES (@audId, @s, @id, @type, @grade, @class, @role);",
                    ct,
                    ("@audId", SqlDbType.UniqueIdentifier, Guid.NewGuid()),
                    ("@s", SqlDbType.UniqueIdentifier, schoolId),
                    ("@id", SqlDbType.UniqueIdentifier, circularId),
                    ("@type", SqlDbType.VarChar, aud.AudienceType == "school" ? "all_school" : aud.AudienceType),
                    ("@grade", SqlDbType.UniqueIdentifier, (object?)aud.GradeLevelId ?? DBNull.Value),
                    ("@class", SqlDbType.UniqueIdentifier, (object?)aud.ClassSectionId ?? DBNull.Value),
                    ("@role", SqlDbType.SmallInt, (object?)aud.RoleId ?? DBNull.Value));
            }
        }

        await Audit(c, t, a, schoolId, scope.Org, "circular.saved", "learning.Circular", circularId, new { x.Title, x.ExpiresOn }, ct);
        await ExecCommand(c,t,"UPDATE learning.Circular SET EventKind=@kind,EventStartsAtUtc=@start,EventEndsAtUtc=@end,EventLocation=@location WHERE SchoolId=@s AND CircularId=@id;",ct,("@s",SqlDbType.UniqueIdentifier,schoolId),("@id",SqlDbType.UniqueIdentifier,circularId),("@kind",SqlDbType.VarChar,x.EventKind),("@start",SqlDbType.DateTime2,x.EventKind=="notice"?null:x.EventStartsAt?.UtcDateTime),("@end",SqlDbType.DateTime2,x.EventKind=="notice"?null:x.EventEndsAt?.UtcDateTime),("@location",SqlDbType.NVarChar,x.EventKind=="notice"?null:x.EventLocation?.Trim()));
        await t.CommitAsync(ct);

        return new { id = circularId };
    }

    public async Task<object> PublishCircular(AccountSession a, Guid school, Guid circularId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "circulars.manage", ct);

        var list = await QueryRows(
            c, t,
            "SELECT Status FROM learning.Circular WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND CircularId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, circularId));

        if (list.Count == 0)
        {
            throw new OperationProblem(404, "التعميم غير موجود.");
        }

        var st = (string)list[0]["Status"]!;
        if (st == "published")
        {
            return new { id = circularId, status = "published" };
        }

        await ExecCommand(
            c, t,
            "UPDATE learning.Circular SET Status = 'published', PublishedAtUtc = SYSUTCDATETIME() WHERE SchoolId = @s AND CircularId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, circularId));

        await Audit(c, t, a, schoolId, scope.Org, "circular.published", "learning.Circular", circularId, new { status = "published" }, ct);
        await t.CommitAsync(ct);

        return new { id = circularId, status = "published" };
    }

    public async Task<object> AcknowledgeCircular(AccountSession a, Guid school, Guid circularId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "circulars.read", ct);

        var extraPredicate = await CircularManager(c, t, a, ct)
            ? ""
            : NonManagerCircularAudiencePredicate;

        var eligible = await QueryRows(
            c, t,
            "SELECT 1 FROM learning.Circular c WHERE c.SchoolId = @s AND c.CircularId = @id AND c.Status = 'published' AND (c.ExpiresOn IS NULL OR c.ExpiresOn >= @today) " + extraPredicate + ";",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, circularId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@role", SqlDbType.VarChar, a.Role),
            ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)));

        if (eligible.Count == 0)
        {
            throw new OperationProblem(404, "التعميم غير موجود أو غير متاح لتأكيد الاطلاع.");
        }

        var exists = await QueryRows(
            c, t,
            "SELECT 1 FROM learning.CircularAcknowledgement WHERE SchoolId = @s AND CircularId = @id AND UserId = @u;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, circularId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id));

        if (exists.Count == 0)
        {
            await ExecCommand(
                c, t,
                "INSERT learning.CircularAcknowledgement (SchoolId, CircularId, UserId, AcknowledgedAtUtc) VALUES (@s, @id, @u, SYSUTCDATETIME());",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, circularId),
                ("@u", SqlDbType.UniqueIdentifier, a.Id));

            await Audit(c, t, a, schoolId, scope.Org, "circular.acknowledged", "learning.Circular", circularId, new { acknowledged = true }, ct);
            await t.CommitAsync(ct);
        }

        return new { success = true, circularId };
    }

    // =========================================================================
    // 2. Office Hours & Appointments (الساعات المكتبية والمواعيد)
    // =========================================================================

    public async Task<object> GetSlots(AccountSession a, Guid school, Guid? employeeId, DateOnly? fromDate, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, schoolId, a.Role == "parent" ? "appointments.request" : "appointments.manage", ct);

        var from = (fromDate ?? scope.Today.AddDays(-7)).ToDateTime(TimeOnly.MinValue);

        var sql =
            "SELECT s.OfficeHourSlotId AS id, s.EmployeeId AS employeeId, s.StartsAtUtc AS startsAt, s.EndsAtUtc AS endsAt, s.Status AS status, " +
            "CONCAT(p.GivenName, N' ', p.FamilyName) AS employeeName, " +
            "CASE WHEN @isParent = 0 OR gUa.UserId = @u THEN apt.AppointmentId ELSE NULL END AS appointmentId, " +
            "CASE WHEN @isParent = 0 OR gUa.UserId = @u THEN apt.Status ELSE NULL END AS appointmentStatus, " +
            "CASE WHEN @isParent = 0 OR gUa.UserId = @u THEN apt.Reason ELSE NULL END AS appointmentReason, CASE WHEN @isParent=0 OR gUa.UserId=@u THEN apt.Revision END AS appointmentRevision, CASE WHEN @isParent=0 OR gUa.UserId=@u THEN apt.DecisionNote END AS decisionNote, " +
            "CASE WHEN @isParent = 0 OR gUa.UserId = @u THEN CONCAT(stP.GivenName, N' ', stP.FamilyName) ELSE NULL END AS studentName, " +
            "CASE WHEN @isParent = 0 OR gUa.UserId = @u THEN CONCAT(gP.GivenName, N' ', gP.FamilyName) ELSE NULL END AS guardianName " +
            "FROM operations.OfficeHourSlot s " +
            "JOIN people.EmployeeProfile em ON em.EmployeeId = s.EmployeeId AND em.SchoolId = s.SchoolId " +
            "JOIN people.Person p ON p.PersonId = em.PersonId " +
            "LEFT JOIN operations.Appointment apt ON apt.OfficeHourSlotId = s.OfficeHourSlotId AND apt.SchoolId = s.SchoolId AND apt.Status <> 'cancelled' " +
            "LEFT JOIN people.StudentProfile st ON st.StudentId = apt.StudentId " +
            "LEFT JOIN people.Person stP ON stP.PersonId = st.PersonId " +
            "LEFT JOIN people.GuardianProfile g ON g.GuardianId = apt.GuardianId " +
            "LEFT JOIN people.Person gP ON gP.PersonId = g.PersonId " +
            "LEFT JOIN security.UserAccount gUa ON gUa.PersonId = g.PersonId " +
            "WHERE s.SchoolId = @s AND s.StartsAtUtc >= @from AND s.Status <> 'cancelled' ";

        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@from", SqlDbType.DateTime2, from),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@isParent", SqlDbType.Bit, a.Role == "parent")
        };

        if (a.Role == "teacher")
        {
            // Teachers are strictly restricted to their own slots even if employeeId is passed
            sql += " AND em.PersonId = (SELECT PersonId FROM security.UserAccount WHERE UserId = @u) ";
            if (employeeId.HasValue)
            {
                sql += " AND s.EmployeeId = @empId ";
                ps.Add(("@empId", SqlDbType.UniqueIdentifier, employeeId.Value));
            }
        }
        else if (employeeId.HasValue)
        {
            sql += " AND s.EmployeeId = @empId ";
            ps.Add(("@empId", SqlDbType.UniqueIdentifier, employeeId.Value));
        }

        if(a.Role=="parent"){
            sql+=" AND EXISTS(SELECT 1 FROM academic.TeachingAssignment ta JOIN people.StudentEnrollment se ON se.SchoolId=ta.SchoolId AND se.ClassSectionId=ta.ClassSectionId AND se.SchoolYearId=ta.SchoolYearId JOIN people.StudentGuardian sg ON sg.SchoolId=se.SchoolId AND sg.StudentId=se.StudentId JOIN people.GuardianProfile gp ON gp.GuardianId=sg.GuardianId JOIN security.UserAccount pu ON pu.PersonId=gp.PersonId WHERE ta.SchoolId=s.SchoolId AND ta.EmployeeId=s.EmployeeId AND ta.Status='active' AND se.Status='active' AND sg.Status='active' AND @eligibilityDate BETWEEN se.StartDate AND COALESCE(se.EndDate,'99991231') AND @eligibilityDate BETWEEN sg.ValidFrom AND COALESCE(sg.ValidTo,'99991231') AND pu.UserId=@u)";
            ps.Add(("@eligibilityDate",SqlDbType.Date,scope.Today.ToDateTime(TimeOnly.MinValue)));
        }
        sql += " ORDER BY s.StartsAtUtc ASC;";

        var records = await QueryRows(c, null, sql, ct, ps.ToArray());

        List<Dictionary<string, object?>> students;
        var today = scope.Today.ToDateTime(TimeOnly.MinValue);
        if (a.Role == "parent")
        {
            students = await QueryRows(
                c, null,
                "SELECT st.StudentId AS id, st.StudentNumber AS number, CONCAT(p.GivenName, N' ', p.FamilyName) AS name " +
                "FROM people.GuardianProfile g " +
                "JOIN security.UserAccount u ON u.PersonId = g.PersonId " +
                "JOIN people.StudentGuardian sg ON sg.GuardianId = g.GuardianId AND sg.SchoolId = @s AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today) " +
                "JOIN people.StudentProfile st ON st.StudentId = sg.StudentId AND st.SchoolId = sg.SchoolId " +
                "JOIN people.Person p ON p.PersonId = st.PersonId " +
                "WHERE u.UserId = @u " +
                "ORDER BY p.GivenName, p.FamilyName;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@u", SqlDbType.UniqueIdentifier, a.Id),
                ("@today", SqlDbType.Date, today));
        }
        else if (a.Role == "teacher")
        {
            students = [];
        }
        else
        {
            students = await QueryRows(
                c, null,
                "SELECT TOP 50 st.StudentId AS id, st.StudentNumber AS number, CONCAT(p.GivenName, N' ', p.FamilyName) AS name " +
                "FROM people.StudentProfile st " +
                "JOIN people.Person p ON p.PersonId = st.PersonId " +
                "WHERE st.SchoolId = @s AND st.Status = 'active' " +
                "ORDER BY p.GivenName, p.FamilyName;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId));
        }

        var employees = await QueryRows(
            c, null,
            "SELECT em.EmployeeId AS id, em.EmployeeNumber AS number, CONCAT(p.GivenName, N' ', p.FamilyName) AS name " +
            "FROM people.EmployeeProfile em " +
            "JOIN people.Person p ON p.PersonId = em.PersonId " +
            "WHERE em.SchoolId = @s AND em.EmploymentStatus = 'active' " +
            "ORDER BY p.GivenName, p.FamilyName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        return new { records, students, employees,timeZone=await SchoolZone(c,null,schoolId,ct) };
    }

    public async Task<object> CreateSlot(AccountSession a, Guid school, SlotInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        if (x.EndsAtUtc <= x.StartsAtUtc || x.StartsAtUtc <= DateTime.UtcNow || (x.EndsAtUtc-x.StartsAtUtc).TotalHours>8)
        {
            throw new OperationProblem(400, "وقت انتهاء الفترة يجب أن يكون بعد وقت بدئها.");
        }

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "appointments.manage", ct);

        Guid empId;
        if (x.EmployeeId.HasValue && x.EmployeeId.Value != Guid.Empty && (a.Role is "admin" or "principal"))
        {
            empId = x.EmployeeId.Value;
        }
        else
        {
            empId = await Employee(c, t, a, schoolId, ct);
        }

        await MeetingAvailable(c,t,schoolId,empId,x.StartsAtUtc,x.EndsAtUtc,ct);
        var slotId = Guid.NewGuid();

        await ExecCommand(
            c, t,
            "INSERT operations.OfficeHourSlot (OfficeHourSlotId, SchoolId, EmployeeId, StartsAtUtc, EndsAtUtc, Status) " +
            "VALUES (@id, @s, @emp, @start, @end, 'open');",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, slotId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@emp", SqlDbType.UniqueIdentifier, empId),
            ("@start", SqlDbType.DateTime2, x.StartsAtUtc),
            ("@end", SqlDbType.DateTime2, x.EndsAtUtc));

        await Audit(c, t, a, schoolId, scope.Org, "appointment.slot.created", "operations.OfficeHourSlot", slotId, new { empId, x.StartsAtUtc, x.EndsAtUtc }, ct);
        await t.CommitAsync(ct);

        return new { id = slotId };
    }

    public async Task<object> BookAppointment(AccountSession a, Guid school, AppointmentInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.Reason, 1000, "سبب طلب الموعد");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "appointments.request", ct);

        // Fetch guardian profile for current user
        var gList = await QueryRows(
            c, t,
            "SELECT g.GuardianId FROM people.GuardianProfile g JOIN security.UserAccount u ON u.PersonId = g.PersonId WHERE u.UserId = @u;",
            ct,
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        if (gList.Count == 0)
        {
            throw new OperationProblem(403, "حسابك غير مرتبط بملف ولي أمر فعال في هذه المدرسة.");
        }

        var guardianId = (Guid)gList[0]["GuardianId"]!;
        var activeLink = await QueryRows(
            c, t,
            "SELECT 1 FROM people.StudentGuardian WHERE SchoolId = @s AND GuardianId = @gId AND StudentId = @stId AND Status = 'active' AND ValidFrom <= @today AND (ValidTo IS NULL OR ValidTo >= @today);",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@gId", SqlDbType.UniqueIdentifier, guardianId),
            ("@stId", SqlDbType.UniqueIdentifier, x.StudentId),
            ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)));
        if (activeLink.Count == 0)
            throw new OperationProblem(403, "لا توجد علاقة ولي أمر سارية حالياً مع الطالب المحدد.");

        // Lock slot and verify status is 'open'
        var slotList = await QueryRows(
            c, t,
            "SELECT OfficeHourSlotId, Status, StartsAtUtc,EndsAtUtc,EmployeeId FROM operations.OfficeHourSlot WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND OfficeHourSlotId = @slotId;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@slotId", SqlDbType.UniqueIdentifier, x.OfficeHourSlotId));

        if (slotList.Count == 0)
        {
            throw new OperationProblem(404, "الفترة المحددة غير موجودة.");
        }

        var slotStatus = (string)slotList[0]["Status"]!;
        if (slotStatus != "open" || (DateTime)slotList[0]["StartsAtUtc"]! <= DateTime.UtcNow)
        {
            throw new OperationProblem(409, "هذا الموعد محجوز بالفعل أو ملغى. اختر موعداً آخر.");
        }

        var teacher=(Guid)slotList[0]["EmployeeId"]!;
        var eligible=await QueryRows(c,t,"SELECT TOP(1) ta.TeachingAssignmentId FROM academic.TeachingAssignment ta JOIN people.StudentEnrollment en ON en.SchoolId=ta.SchoolId AND en.ClassSectionId=ta.ClassSectionId AND en.SchoolYearId=ta.SchoolYearId JOIN core.AcademicTerm term ON term.TermId=ta.TermId WHERE ta.SchoolId=@s AND ta.EmployeeId=@e AND en.StudentId=@student AND en.Status='active' AND ta.Status='active' AND term.Status IN('active','planned') AND @today BETWEEN en.StartDate AND COALESCE(en.EndDate,'99991231');",ct,("@s",SqlDbType.UniqueIdentifier,schoolId),("@e",SqlDbType.UniqueIdentifier,teacher),("@student",SqlDbType.UniqueIdentifier,x.StudentId),("@today",SqlDbType.Date,scope.Today.ToDateTime(TimeOnly.MinValue)));
        if(eligible.Count==0)throw new OperationProblem(403,"المعلم غير مسند حاليًا لشعبة الطالب المختار.");
        await MeetingAvailable(c,t,schoolId,teacher,(DateTime)slotList[0]["StartsAtUtc"]!,(DateTime)slotList[0]["EndsAtUtc"]!,ct);
        await FamilyAvailable(c,t,schoolId,guardianId,x.StudentId,(DateTime)slotList[0]["StartsAtUtc"]!,(DateTime)slotList[0]["EndsAtUtc"]!,null,ct);
        var aptId = Guid.NewGuid();

        // Update slot status to closed (booked)
        await ExecCommand(
            c, t,
            "UPDATE operations.OfficeHourSlot SET Status = 'closed' WHERE SchoolId = @s AND OfficeHourSlotId = @slotId;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@slotId", SqlDbType.UniqueIdentifier, x.OfficeHourSlotId));

        // Insert appointment (Trigger TR_Appointment_CoverageIntegrity will verify active StudentGuardian relation)
        await ExecCommand(
            c, t,
            "INSERT operations.Appointment (AppointmentId, SchoolId, OfficeHourSlotId, GuardianId, StudentId, Reason, Status) " +
            "VALUES (@id, @s, @slotId, @gId, @stId, @reason, 'requested');",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, aptId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@slotId", SqlDbType.UniqueIdentifier, x.OfficeHourSlotId),
            ("@gId", SqlDbType.UniqueIdentifier, guardianId),
            ("@stId", SqlDbType.UniqueIdentifier, x.StudentId),
            ("@reason", SqlDbType.NVarChar, x.Reason.Trim()));

        await NotifyAppointment(c,t,schoolId,aptId,true,scope.Today,ct);
        await Audit(c, t, a, schoolId, scope.Org, "appointment.requested", "operations.Appointment", aptId, new { guardianId, x.StudentId, x.OfficeHourSlotId }, ct);
        await t.CommitAsync(ct);

        return new { id = aptId, status = "requested" };
    }

    // =========================================================================
    // 3. Internal Messaging & Conversations (المحادثات والرسائل)
    // =========================================================================

    public async Task<object> GetRecipients(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, schoolId, "communications.read", ct);
        var rows = await MessagingPolicy.Recipients(c, null, a, schoolId, scope.Today, ct);
        return new { recipients = rows };
    }

    public async Task<object> GetConversations(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "communications.read", ct);

        var sql =
            "SELECT cv.ConversationId AS id, cv.Subject AS subject, cv.CreatedAtUtc AS createdAt, " +
            "(SELECT TOP 1 m.Body FROM learning.Message m WHERE m.SchoolId = cv.SchoolId AND m.ConversationId = cv.ConversationId ORDER BY m.SentAtUtc DESC) AS lastMessage, " +
            "(SELECT TOP 1 m.SentAtUtc FROM learning.Message m WHERE m.SchoolId = cv.SchoolId AND m.ConversationId = cv.ConversationId ORDER BY m.SentAtUtc DESC) AS lastMessageAt, " +
            "(SELECT COUNT(*) FROM learning.ConversationMember cm WHERE cm.SchoolId = cv.SchoolId AND cm.ConversationId = cv.ConversationId) AS memberCount " +
            "FROM learning.Conversation cv " +
            "JOIN learning.ConversationMember mem ON mem.ConversationId = cv.ConversationId AND mem.SchoolId = cv.SchoolId " +
            "WHERE cv.SchoolId = @s AND mem.UserId = @u AND mem.LeftAtUtc IS NULL " +
            "ORDER BY COALESCE((SELECT TOP 1 m.SentAtUtc FROM learning.Message m WHERE m.SchoolId = cv.SchoolId AND m.ConversationId = cv.ConversationId ORDER BY m.SentAtUtc DESC), cv.CreatedAtUtc) DESC;";

        var records = await QueryRows(c, null, sql, ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id));

        return new { records };
    }

    public async Task<object> CreateConversation(AccountSession a, Guid school, ConversationInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.Subject, 250, "موضوع المحادثة");
        Text(x.InitialMessage, 4000, "الرسالة الأولى");
        if (x.ParticipantUserIds is null || x.ParticipantUserIds.Count == 0)
        {
            throw new OperationProblem(400, "يجب اختيار مستلم واحد على الأقل.");
        }

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "communications.send", ct);
        var others = x.ParticipantUserIds.Where(id => id != a.Id).Distinct().ToList();
        await MessagingPolicy.RequireParticipants(c, t, a, schoolId, scope.Today, others, ct);

        var convId = Guid.NewGuid();
        var now = DateTime.UtcNow;

        await ExecCommand(
            c, t,
            "INSERT learning.Conversation (ConversationId, SchoolId, Subject, CreatedByUserId, CreatedAtUtc) " +
            "VALUES (@id, @s, @subj, @u, @now);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, convId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@subj", SqlDbType.NVarChar, x.Subject.Trim()),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@now", SqlDbType.DateTime2, now));

        var participants = others.Append(a.Id).ToList();
        foreach (var uid in participants)
        {
            await ExecCommand(
                c, t,
                "INSERT learning.ConversationMember (ConversationMemberId, SchoolId, ConversationId, UserId, JoinedAtUtc) " +
                "VALUES (@mid, @s, @cid, @uid, @now);",
                ct,
                ("@mid", SqlDbType.UniqueIdentifier, Guid.NewGuid()),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@cid", SqlDbType.UniqueIdentifier, convId),
                ("@uid", SqlDbType.UniqueIdentifier, uid),
                ("@now", SqlDbType.DateTime2, now));
        }

        var msgId = Guid.NewGuid();
        await ExecCommand(
            c, t,
            "INSERT learning.Message (MessageId, SchoolId, ConversationId, SenderUserId, Body, SentAtUtc) " +
            "VALUES (@id, @s, @cid, @u, @body, @now);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, msgId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@cid", SqlDbType.UniqueIdentifier, convId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@body", SqlDbType.NVarChar, x.InitialMessage.Trim()),
            ("@now", SqlDbType.DateTime2, now));

        await Audit(c, t, a, schoolId, scope.Org, "conversation.created", "learning.Conversation", convId, new { x.Subject, participantCount = participants.Count }, ct);
        await t.CommitAsync(ct);

        return new { id = convId, messageId = msgId };
    }

    /// <summary>Newest page first; records inside a page are oldest→newest. nextCursor loads older messages.</summary>
    public async Task<object> GetMessages(AccountSession a, Guid school, Guid conversationId, string? cursor, int offset, int limit, CancellationToken ct)
    {
        var schoolId = School(a, school);
        var page = Keyset.Parse($"comm.messages|{schoolId}|{conversationId}", cursor, offset, limit,
            new KeyColumn("m.SentAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("m.MessageId", SqlDbType.UniqueIdentifier, true));
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "communications.read", ct);

        // Verify active member
        var memberCheck = await QueryRows(
            c, null,
            "SELECT ConversationMemberId FROM learning.ConversationMember WHERE SchoolId = @s AND ConversationId = @cvId AND UserId = @u AND LeftAtUtc IS NULL;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@cvId", SqlDbType.UniqueIdentifier, conversationId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id));

        if (memberCheck.Count == 0 && !(a.Role == "admin" && await awn_mvc.AccountManagement.SqlPermissionGate.AllowsAsync(c, null, a, "communications.manage", ct)))
        {
            throw new OperationProblem(403, "أنت لست عضواً في هذه المحادثة.");
        }

        var sql =
            "SELECT m.MessageId AS id, m.Body AS body, m.SentAtUtc AS sentAt, " +
            "COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(p.GivenName, N' ', p.FamilyName))), N''), u.Username) AS senderUsername, " +
            "m.AttachmentFileObjectId AS attachmentId, " +
            "CASE WHEN m.SenderUserId = @u THEN 1 ELSE 0 END AS isMine" + page.Select + " " +
            "FROM learning.Message m " +
            "JOIN security.UserAccount u ON u.UserId = m.SenderUserId " +
            "LEFT JOIN people.Person p ON p.PersonId = u.PersonId " +
            "WHERE m.SchoolId = @s AND m.ConversationId = @cvId" + page.Where +
            page.OrderBy +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;";

        var rows = await QueryRows(c, null, sql, ct,
            new (string, SqlDbType, object?)[]
            {
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@cvId", SqlDbType.UniqueIdentifier, conversationId),
                ("@u", SqlDbType.UniqueIdentifier, a.Id),
                ("@off", SqlDbType.Int, offset),
                ("@lim", SqlDbType.Int, page.Fetch)
            }.Concat(page.Parameters).ToArray());

        var (records, nextCursor) = page.Page(rows);
        records.Reverse();
        return new { records, offset, limit, nextCursor };
    }

    public async Task<object> SendMessage(AccountSession a, Guid school, Guid conversationId, MessageInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.Body, 4000, "نص الرسالة");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "communications.send", ct);
        await MessagingPolicy.RequireReply(c, t, a, schoolId, scope.Today, conversationId, ct);
        if (x.AttachmentFileId is Guid attachment && (await QueryRows(
            c, t,
            "SELECT FileObjectId FROM core.FileObject WHERE SchoolId = @s AND FileObjectId = @file AND UploadedByUserId = @u AND Status = 'active';",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@file", SqlDbType.UniqueIdentifier, attachment),
            ("@u", SqlDbType.UniqueIdentifier, a.Id))).Count == 0)
        {
            throw new OperationProblem(404, "المرفق غير متاح.");
        }

        var msgId = Guid.NewGuid();

        await ExecCommand(
            c, t,
            "INSERT learning.Message (MessageId, SchoolId, ConversationId, SenderUserId, Body, AttachmentFileObjectId) " +
            "VALUES (@id, @s, @cvId, @u, @body, @att);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, msgId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@cvId", SqlDbType.UniqueIdentifier, conversationId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@body", SqlDbType.NVarChar, x.Body.Trim()),
            ("@att", SqlDbType.UniqueIdentifier, (object?)x.AttachmentFileId ?? DBNull.Value));

        await Audit(c, t, a, schoolId, scope.Org, "message.sent", "learning.Message", msgId, new { conversationId }, ct);
        await t.CommitAsync(ct);

        return new { id = msgId };
    }
}
