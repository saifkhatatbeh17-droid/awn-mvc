using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.Behavior;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CategoryInput(
    Guid? Id,
    [Required, StringLength(50)] string Code,
    [Required, StringLength(160)] string Name,
    [Required] short DefaultPoints,
    string? Status
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record BehaviorEntryInput(
    [Required] Guid StudentId,
    [Required] Guid CategoryId,
    [Required] short Points,
    [Required, StringLength(2000)] string Note,
    DateTime? OccurredAt
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ReverseInput(
    [Required, StringLength(1000)] string Reason
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record IncidentPartyInput(
    [Required] Guid PersonId,
    [Required, StringLength(30)] string PartyRole,
    [StringLength(1000)] string? Notes
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record IncidentInput(
    [Required] DateTime OccurredAt,
    [Required, StringLength(50)] string CategoryCode,
    [Required, StringLength(20)] string Severity,
    [Required, StringLength(2000)] string Summary,
    [StringLength(3000)] string? FollowUp,
    [Required, StringLength(20)] string Confidentiality,
    List<IncidentPartyInput>? Parties
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record IncidentUpdateInput(
    [Required] string Revision,
    [Required, StringLength(20)] string Status,
    [Required, StringLength(20)] string Severity,
    [StringLength(3000)] string? FollowUp,
    List<IncidentPartyInput>? Parties
);

public sealed class BehaviorService(SqlAccountStore accounts)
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

    public async Task<object> GetOptions(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, schoolId, "behavior.read", ct);
        var today = scope.Today.ToDateTime(TimeOnly.MinValue);

        var categories = await QueryRows(
            c, null,
            "SELECT BehaviorCategoryId AS id, Code AS code, Name AS name, DefaultPoints AS defaultPoints, Status AS status " +
            "FROM operations.BehaviorCategory WHERE SchoolId = @s AND Status = 'active' ORDER BY DefaultPoints DESC, Name;",
            ct, ("@s", SqlDbType.UniqueIdentifier, schoolId));

        var classes = a.Role is "student" or "parent"
            ? []
            : await QueryRows(
                c, null,
                "SELECT ClassSectionId AS id, Name AS name FROM academic.ClassSection " +
                "WHERE SchoolId = @s AND Status = 'active' ORDER BY Name;",
                ct, ("@s", SqlDbType.UniqueIdentifier, schoolId));

        var studentWhere = a.Role == "student"
            ? "AND st.PersonId = (SELECT PersonId FROM security.UserAccount WHERE UserId = @u) "
            : a.Role == "parent"
                ? "AND EXISTS (SELECT 1 FROM people.StudentGuardian sg JOIN people.GuardianProfile gp ON gp.GuardianId = sg.GuardianId JOIN security.UserAccount u ON u.PersonId = gp.PersonId WHERE sg.SchoolId = st.SchoolId AND sg.StudentId = st.StudentId AND u.UserId = @u AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today)) "
                : "";

        var students = await QueryRows(
            c, null,
            "SELECT TOP 100 st.StudentId AS id, st.StudentNumber AS number, CONCAT(p.GivenName, N' ', p.FamilyName) AS name " +
            "FROM people.StudentProfile st " +
            "JOIN people.Person p ON p.PersonId = st.PersonId " +
            "WHERE st.SchoolId = @s AND st.Status = 'active' " + studentWhere + "ORDER BY p.GivenName, p.FamilyName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@today", SqlDbType.Date, today));

        return new
        {
            categories,
            classes,
            students,
            severities = new[] { "low", "medium", "high", "critical" },
            confidentialityLevels = new[] { "school", "restricted", "highly_restricted" },
            incidentStatuses = new[] { "open", "investigating", "follow_up", "resolved", "closed" }
        };
    }

    public async Task<object> GetCategories(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "behavior.read", ct);

        var records = await QueryRows(
            c, null,
            "SELECT BehaviorCategoryId AS id, Code AS code, Name AS name, DefaultPoints AS defaultPoints, Status AS status, CreatedAtUtc AS createdAt " +
            "FROM operations.BehaviorCategory WHERE SchoolId = @s ORDER BY Status DESC, DefaultPoints DESC, Name;",
            ct, ("@s", SqlDbType.UniqueIdentifier, schoolId));

        return new { records };
    }

    public async Task<object> SaveCategory(AccountSession a, Guid school, CategoryInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.Name, 160, "اسم تصنيف السلوك");
        Text(x.Code, 50, "رمز التصنيف");
        if (x.DefaultPoints == 0)
        {
            throw new OperationProblem(400, "النقاط الافتراضية يجب ألا تساوي صفراً.");
        }

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "behavior.manage", ct);

        Guid categoryId;
        if (x.Id.HasValue && x.Id.Value != Guid.Empty)
        {
            categoryId = x.Id.Value;
            var status = x.Status is "active" or "inactive" ? x.Status : "active";
            await ExecCommand(
                c, t,
                "UPDATE operations.BehaviorCategory SET Name = @name, DefaultPoints = @pts, Status = @st " +
                "WHERE SchoolId = @s AND BehaviorCategoryId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, categoryId),
                ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                ("@pts", SqlDbType.SmallInt, x.DefaultPoints),
                ("@st", SqlDbType.VarChar, status));
        }
        else
        {
            categoryId = Guid.NewGuid();
            var exists = await QueryRows(
                c, t,
                "SELECT 1 FROM operations.BehaviorCategory WHERE SchoolId = @s AND Code = @code;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@code", SqlDbType.NVarChar, x.Code.Trim().ToLowerInvariant()));

            if (exists.Count > 0)
            {
                throw new OperationProblem(409, "رمز تصنيف السلوك مستخدم بالفعل في هذه المدرسة.");
            }

            await ExecCommand(
                c, t,
                "INSERT operations.BehaviorCategory (BehaviorCategoryId, SchoolId, Code, Name, DefaultPoints, Status) " +
                "VALUES (@id, @s, @code, @name, @pts, 'active');",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, categoryId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@code", SqlDbType.NVarChar, x.Code.Trim().ToLowerInvariant()),
                ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                ("@pts", SqlDbType.SmallInt, x.DefaultPoints));
        }

        await Audit(c, t, a, schoolId, scope.Org, "behavior.category.saved", "operations.BehaviorCategory", categoryId, new { x.Code, x.DefaultPoints }, ct);
        await t.CommitAsync(ct);

        return new { id = categoryId };
    }

    public async Task<object> GetEntries(
        AccountSession a,
        Guid school,
        Guid? studentId,
        Guid? classId,
        string? cursor,
        int offset,
        int limit,
        CancellationToken ct)
    {
        var schoolId = School(a, school);
        var page = Keyset.Parse($"behavior.entries|{schoolId}|{a.Id}|{studentId}|{classId}", cursor, offset, limit,
            new KeyColumn("e.OccurredAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("e.CreatedAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("e.BehaviorEntryId", SqlDbType.UniqueIdentifier, true));
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, schoolId, "behavior.read", ct);

        // Security role filters:
        string roleFilter = "";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@off", SqlDbType.Int, offset),
            ("@lim", SqlDbType.Int, page.Fetch)
        };

        if (a.Role == "student")
        {
            // Student sees only their own positive entries
            roleFilter = " AND s.PersonId = (SELECT PersonId FROM security.UserAccount WHERE UserId = @u) AND e.Points > 0 ";
            ps.Add(("@u", SqlDbType.UniqueIdentifier, a.Id));
        }
        else if (a.Role == "parent")
        {
            // Parent sees only linked children entries within active date window
            roleFilter = " AND EXISTS (SELECT 1 FROM people.StudentGuardian sg JOIN people.GuardianProfile gp ON gp.GuardianId = sg.GuardianId JOIN security.UserAccount u ON u.PersonId = gp.PersonId WHERE sg.SchoolId = e.SchoolId AND sg.StudentId = e.StudentId AND u.UserId = @u AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today)) ";
            ps.Add(("@u", SqlDbType.UniqueIdentifier, a.Id));
            ps.Add(("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)));
            if (studentId.HasValue)
            {
                roleFilter += " AND e.StudentId = @stId ";
                ps.Add(("@stId", SqlDbType.UniqueIdentifier, studentId.Value));
            }
        }
        else
        {
            if (studentId.HasValue)
            {
                roleFilter += " AND e.StudentId = @stId ";
                ps.Add(("@stId", SqlDbType.UniqueIdentifier, studentId.Value));
            }
            if (classId.HasValue)
            {
                roleFilter += " AND EXISTS (SELECT 1 FROM people.StudentEnrollment en WHERE en.SchoolId = e.SchoolId AND en.StudentId = e.StudentId AND en.ClassSectionId = @clsId AND en.Status = 'active') ";
                ps.Add(("@clsId", SqlDbType.UniqueIdentifier, classId.Value));
            }
        }

        var countSql = "SELECT COUNT(*) AS n FROM operations.BehaviorEntry e JOIN people.StudentProfile s ON s.StudentId = e.StudentId WHERE e.SchoolId = @s " + roleFilter;
        object? total = page.HasCursor ? null : (await QueryRows(c, null, countSql, ct, ps.ToArray()))[0]["n"];

        var listSql =
            "SELECT e.BehaviorEntryId AS id, e.StudentId AS studentId, CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName, " +
            "s.StudentNumber AS studentNumber, c.Name AS categoryName, c.Code AS categoryCode, e.Points AS points, e.Note AS note, " +
            "e.OccurredAtUtc AS occurredAt, e.CreatedAtUtc AS createdAt, e.ReversesBehaviorEntryId AS reversesId, " +
            "CASE WHEN r.BehaviorEntryId IS NOT NULL THEN 1 ELSE 0 END AS isReversed, " +
            "u.Username AS recordedBy" + page.Select + " " +
            "FROM operations.BehaviorEntry e " +
            "JOIN people.StudentProfile s ON s.StudentId = e.StudentId " +
            "JOIN people.Person p ON p.PersonId = s.PersonId " +
            "JOIN operations.BehaviorCategory c ON c.BehaviorCategoryId = e.BehaviorCategoryId " +
            "LEFT JOIN security.UserAccount u ON u.UserId = e.RecordedByUserId " +
            "LEFT JOIN operations.BehaviorEntry r ON r.SchoolId = e.SchoolId AND r.ReversesBehaviorEntryId = e.BehaviorEntryId " +
            "WHERE e.SchoolId = @s " + roleFilter + page.Where +
            page.OrderBy +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;";

        var (records, nextCursor) = page.Page(await QueryRows(c, null, listSql, ct, ps.Concat(page.Parameters).ToArray()));

        // Net points summary if a student is filtered:
        decimal? netPoints = null;
        if (studentId.HasValue)
        {
            // The same role filter as the list: a parent or student never learns another child's score this way.
            if (!ps.Any(p => p.Item1 == "@stId"))
                ps.Add(("@stId", SqlDbType.UniqueIdentifier, studentId.Value));
            var sumSql = "SELECT COALESCE(SUM(e.Points), 0) AS net FROM operations.BehaviorEntry e JOIN people.StudentProfile s ON s.StudentId = e.StudentId WHERE e.SchoolId = @s AND e.StudentId = @stId " + roleFilter + ";";
            var sumRes = await QueryRows(c, null, sumSql, ct, ps.ToArray());
            if (sumRes.Count > 0)
            {
                netPoints = Convert.ToDecimal(sumRes[0]["net"]);
            }
        }

        return new
        {
            records,
            total,
            netPoints,
            offset,
            limit,
            nextCursor
        };
    }

    public async Task<object> RecordEntry(AccountSession a, Guid school, BehaviorEntryInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.Note, 2000, "الملاحظة السلوكية");
        if (x.Points == 0)
        {
            throw new OperationProblem(400, "النقاط يجب ألا تساوي صفراً.");
        }

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "behavior.manage", ct);

        // Validate active student in this school
        var studentCheck = await QueryRows(
            c, t,
            "SELECT s.StudentId FROM people.StudentProfile s WHERE s.SchoolId = @s AND s.StudentId = @stId;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@stId", SqlDbType.UniqueIdentifier, x.StudentId));

        if (studentCheck.Count == 0)
        {
            throw new OperationProblem(404, "ملف الطالب غير متاح أو لا يتبع هذه المدرسة.");
        }

        // Validate category
        var catCheck = await QueryRows(
            c, t,
            "SELECT BehaviorCategoryId, DefaultPoints FROM operations.BehaviorCategory WHERE SchoolId = @s AND BehaviorCategoryId = @catId AND Status = 'active';",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@catId", SqlDbType.UniqueIdentifier, x.CategoryId));

        if (catCheck.Count == 0)
        {
            throw new OperationProblem(404, "تصنيف السلوك غير متاح.");
        }

        var entryId = Guid.NewGuid();
        var occurredAt = x.OccurredAt ?? DateTime.UtcNow;

        await ExecCommand(
            c, t,
            "INSERT operations.BehaviorEntry (BehaviorEntryId, SchoolId, StudentId, BehaviorCategoryId, Points, Note, RecordedByUserId, OccurredAtUtc) " +
            "VALUES (@id, @s, @stId, @catId, @pts, @note, @u, @occurred);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, entryId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@stId", SqlDbType.UniqueIdentifier, x.StudentId),
            ("@catId", SqlDbType.UniqueIdentifier, x.CategoryId),
            ("@pts", SqlDbType.SmallInt, x.Points),
            ("@note", SqlDbType.NVarChar, x.Note.Trim()),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@occurred", SqlDbType.DateTime2, occurredAt));

        await Audit(c, t, a, schoolId, scope.Org, "behavior.entry.recorded", "operations.BehaviorEntry", entryId, new { x.StudentId, x.Points }, ct);
        await t.CommitAsync(ct);

        return new { id = entryId, points = x.Points };
    }

    public async Task<object> ReverseEntry(AccountSession a, Guid school, Guid entryId, ReverseInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.Reason, 1000, "سبب إلغاء القيد");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "behavior.manage", ct);

        // Fetch original entry with UPDLOCK, HOLDLOCK
        var origList = await QueryRows(
            c, t,
            "SELECT BehaviorEntryId, StudentId, BehaviorCategoryId, Points, RecordedByUserId, ReversesBehaviorEntryId " +
            "FROM operations.BehaviorEntry WITH (UPDLOCK, HOLDLOCK) " +
            "WHERE SchoolId = @s AND BehaviorEntryId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, entryId));

        if (origList.Count == 0)
        {
            throw new OperationProblem(404, "السجل السلوكي غير موجود.");
        }

        var orig = origList[0];
        if (orig["ReversesBehaviorEntryId"] != null)
        {
            throw new OperationProblem(409, "لا يمكن إلغاء قيد عكسي.");
        }

        // Check if already reversed
        var alreadyReversed = await QueryRows(
            c, t,
            "SELECT 1 FROM operations.BehaviorEntry WHERE SchoolId = @s AND ReversesBehaviorEntryId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, entryId));

        if (alreadyReversed.Count > 0)
        {
            throw new OperationProblem(409, "تم إلغاء هذا القيد السلوكي مسبقاً.");
        }

        // Segregation / Permission check: only author, principal, or admin can reverse
        var authorId = (Guid)orig["RecordedByUserId"]!;
        if (a.Role != "admin" && a.Role != "principal" && authorId != a.Id)
        {
            throw new OperationProblem(403, "إلغاء قيد السلوك متاح لكاتبه أو مدير المدرسة فقط.");
        }

        var reversalId = Guid.NewGuid();
        var origPoints = Convert.ToInt16(orig["Points"]);
        short reversalPoints = (short)(-origPoints); // Exact opposite points to satisfy DB invariant TR_BehaviorEntry_CoverageIntegrity

        var reversalNote = $"[إلغاء]: {x.Reason.Trim()}";

        await ExecCommand(
            c, t,
            "INSERT operations.BehaviorEntry (BehaviorEntryId, SchoolId, StudentId, BehaviorCategoryId, Points, Note, RecordedByUserId, OccurredAtUtc, ReversesBehaviorEntryId) " +
            "VALUES (@id, @s, @stId, @catId, @pts, @note, @u, SYSUTCDATETIME(), @origId);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, reversalId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@stId", SqlDbType.UniqueIdentifier, (Guid)orig["StudentId"]!),
            ("@catId", SqlDbType.UniqueIdentifier, (Guid)orig["BehaviorCategoryId"]!),
            ("@pts", SqlDbType.SmallInt, reversalPoints),
            ("@note", SqlDbType.NVarChar, reversalNote),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@origId", SqlDbType.UniqueIdentifier, entryId));

        await Audit(c, t, a, schoolId, scope.Org, "behavior.entry.reversed", "operations.BehaviorEntry", reversalId, new { originalEntryId = entryId, reason = x.Reason }, ct);
        await t.CommitAsync(ct);

        return new { id = reversalId, reversedEntryId = entryId };
    }

    // =========================================================================
    // Incidents & Critical Issues (الحوادث والمخالفات الحرجة)
    // =========================================================================

    public async Task<object> GetIncidents(
        AccountSession a,
        Guid school,
        string? status,
        string? severity,
        string? cursor,
        int offset,
        int limit,
        CancellationToken ct)
    {
        var schoolId = School(a, school);
        var page = Keyset.Parse($"behavior.incidents|{schoolId}|{a.Role}|{status}|{severity}", cursor, offset, limit,
            new KeyColumn("i.OccurredAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("i.CreatedAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("i.IncidentId", SqlDbType.UniqueIdentifier, true));
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "incidents.read", ct);

        // Confidentiality: 'school' is open to incidents.read, 'restricted' to the management and the person who
        // reported it, 'highly_restricted' to the management only.
        string confidentialityFilter = a.Role is "admin" or "principal"
            ? ""
            : " AND (i.Confidentiality = 'school' OR (i.Confidentiality = 'restricted' AND i.ReportedByUserId = @me)) ";

        var filter = "WHERE i.SchoolId = @s " + confidentialityFilter;
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@me", SqlDbType.UniqueIdentifier, a.Id),
            ("@off", SqlDbType.Int, offset),
            ("@lim", SqlDbType.Int, page.Fetch)
        };

        if (!string.IsNullOrWhiteSpace(status))
        {
            filter += " AND i.Status = @st ";
            ps.Add(("@st", SqlDbType.VarChar, status));
        }

        if (!string.IsNullOrWhiteSpace(severity))
        {
            filter += " AND i.Severity = @sev ";
            ps.Add(("@sev", SqlDbType.VarChar, severity));
        }

        object? total = page.HasCursor ? null : (await QueryRows(c, null, $"SELECT COUNT(*) AS n FROM operations.Incident i {filter};", ct, ps.ToArray()))[0]["n"];

        var listSql =
            "SELECT i.IncidentId AS id, i.OccurredAtUtc AS occurredAt, i.CategoryCode AS categoryCode, " +
            "i.Severity AS severity, i.Summary AS summary, i.FollowUp AS followUp, i.Confidentiality AS confidentiality, " +
            "i.Status AS status, i.CreatedAtUtc AS createdAt, i.RowVersion AS revision, u.Username AS reportedBy, " +
            "(SELECT COUNT(*) FROM operations.IncidentParty p WHERE p.SchoolId = i.SchoolId AND p.IncidentId = i.IncidentId) AS partyCount" + page.Select + " " +
            "FROM operations.Incident i " +
            "LEFT JOIN security.UserAccount u ON u.UserId = i.ReportedByUserId " +
            filter + page.Where +
            page.OrderBy +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;";

        var (records, nextCursor) = page.Page(await QueryRows(c, null, listSql, ct, ps.Concat(page.Parameters).ToArray()));

        return new
        {
            records,
            total,
            offset,
            limit,
            nextCursor
        };
    }

    public async Task<object> GetIncident(AccountSession a, Guid school, Guid incidentId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "incidents.read", ct);

        var incList = await QueryRows(
            c, null,
            "SELECT i.IncidentId AS id, i.OccurredAtUtc AS occurredAt, i.CategoryCode AS categoryCode, " +
            "i.Severity AS severity, i.Summary AS summary, i.FollowUp AS followUp, i.Confidentiality AS confidentiality, " +
            "i.Status AS status, i.CreatedAtUtc AS createdAt, i.RowVersion AS revision, u.Username AS reportedBy, i.ReportedByUserId AS reporterId " +
            "FROM operations.Incident i " +
            "LEFT JOIN security.UserAccount u ON u.UserId = i.ReportedByUserId " +
            "WHERE i.SchoolId = @s AND i.IncidentId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, incidentId));

        if (incList.Count == 0)
        {
            throw new OperationProblem(404, "سجل الحادث غير موجود.");
        }

        var item = incList[0];
        var level = (string)item["confidentiality"]!;
        var reporter = item["reporterId"] as Guid?;
        item.Remove("reporterId");
        if (a.Role is not ("admin" or "principal") && (level == "highly_restricted" || (level == "restricted" && reporter != a.Id)))
        {
            throw new OperationProblem(403, level == "restricted"
                ? "هذا السجل سري ومقيد؛ يراه مدير المدرسة ومن أبلغ عنه فقط."
                : "هذا السجل ذو سرية فائقة ومقيد لمدير المدرسة.");
        }

        var parties = await QueryRows(
            c, null,
            "SELECT p.PersonId AS personId, p.PartyRole AS partyRole, p.Notes AS notes, " +
            "CONCAT(pr.GivenName, N' ', pr.FamilyName) AS personName, p.PartyRole AS personType " +
            "FROM operations.IncidentParty p " +
            "JOIN people.Person pr ON pr.PersonId = p.PersonId " +
            "WHERE p.SchoolId = @s AND p.IncidentId = @id " +
            "ORDER BY p.PartyRole, pr.FamilyName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, incidentId));

        return new { item, parties };
    }

    public async Task<object> ReportIncident(AccountSession a, Guid school, IncidentInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.Summary, 2000, "ملخص الواقعة");
        Text(x.CategoryCode, 50, "رمز تصنيف الواقعة");

        if (x.Severity is not ("low" or "medium" or "high" or "critical"))
        {
            throw new OperationProblem(400, "مستوى الخطورة غير صالح.");
        }

        if (x.Confidentiality is not ("school" or "restricted" or "highly_restricted"))
        {
            throw new OperationProblem(400, "مستوى السرية غير صالح.");
        }

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "incidents.manage", ct);

        var incidentId = Guid.NewGuid();

        await ExecCommand(
            c, t,
            "INSERT operations.Incident (IncidentId, SchoolId, OccurredAtUtc, CategoryCode, Severity, Summary, FollowUp, Confidentiality, Status, ReportedByUserId) " +
            "VALUES (@id, @s, @occurred, @cat, @sev, @sum, @follow, @conf, 'open', @u);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, incidentId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@occurred", SqlDbType.DateTime2, x.OccurredAt),
            ("@cat", SqlDbType.VarChar, x.CategoryCode.Trim()),
            ("@sev", SqlDbType.VarChar, x.Severity),
            ("@sum", SqlDbType.NVarChar, x.Summary.Trim()),
            ("@follow", SqlDbType.NVarChar, (object?)x.FollowUp?.Trim() ?? DBNull.Value),
            ("@conf", SqlDbType.VarChar, x.Confidentiality),
            ("@u", SqlDbType.UniqueIdentifier, a.Id));

        if (x.Parties is not null)
        {
            foreach (var p in x.Parties)
            {
                if (p.PartyRole is not ("reported_by" or "student" or "employee" or "guardian" or "witness" or "other"))
                {
                    throw new OperationProblem(400, "صفة طرف الواقعة غير صالحة.");
                }

                await ExecCommand(
                    c, t,
                    "INSERT operations.IncidentParty (SchoolId, IncidentId, PersonId, PartyRole, Notes) " +
                    "VALUES (@s, @id, @pId, @role, @notes);",
                    ct,
                    ("@s", SqlDbType.UniqueIdentifier, schoolId),
                    ("@id", SqlDbType.UniqueIdentifier, incidentId),
                    ("@pId", SqlDbType.UniqueIdentifier, p.PersonId),
                    ("@role", SqlDbType.VarChar, p.PartyRole),
                    ("@notes", SqlDbType.NVarChar, (object?)p.Notes?.Trim() ?? DBNull.Value));
            }
        }

        await Audit(c, t, a, schoolId, scope.Org, "incident.reported", "operations.Incident", incidentId, new { x.Severity, x.CategoryCode, parties = x.Parties?.Count ?? 0 }, ct);
        await t.CommitAsync(ct);

        return new { id = incidentId };
    }

    public async Task<object> UpdateIncident(AccountSession a, Guid school, Guid incidentId, IncidentUpdateInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        if (x.Status is not ("open" or "investigating" or "follow_up" or "resolved" or "closed"))
        {
            throw new OperationProblem(400, "حالة الحادث غير صالحة.");
        }

        if (x.Severity is not ("low" or "medium" or "high" or "critical"))
        {
            throw new OperationProblem(400, "مستوى الخطورة غير صالح.");
        }

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "incidents.manage", ct);

        // Fetch existing incident and check concurrency revision
        var origList = await QueryRows(
            c, t,
            "SELECT IncidentId, Status, RowVersion AS revision, ReportedByUserId FROM operations.Incident WITH (UPDLOCK, HOLDLOCK) " +
            "WHERE SchoolId = @s AND IncidentId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, incidentId));

        if (origList.Count == 0)
        {
            throw new OperationProblem(404, "سجل الحادث غير موجود.");
        }

        var orig = origList[0];
        Revision((string)orig["revision"]!, x.Revision);

        var currentStatus = (string)orig["Status"]!;
        if (currentStatus == "closed" && x.Status != "closed" && a.Role is not ("admin" or "principal"))
        {
            throw new OperationProblem(403, "إعادة فتح حادث مغلق يحتاج صلاحية مدير المدرسة.");
        }

        await ExecCommand(
            c, t,
            "UPDATE operations.Incident SET Status = @st, Severity = @sev, FollowUp = @follow " +
            "WHERE SchoolId = @s AND IncidentId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, incidentId),
            ("@st", SqlDbType.VarChar, x.Status),
            ("@sev", SqlDbType.VarChar, x.Severity),
            ("@follow", SqlDbType.NVarChar, (object?)x.FollowUp?.Trim() ?? DBNull.Value));

        if (x.Parties is not null)
        {
            // Replace parties with updated list
            await ExecCommand(c, t, "DELETE operations.IncidentParty WHERE SchoolId = @s AND IncidentId = @id;", ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@id", SqlDbType.UniqueIdentifier, incidentId));

            foreach (var p in x.Parties)
            {
                await ExecCommand(
                    c, t,
                    "INSERT operations.IncidentParty (SchoolId, IncidentId, PersonId, PartyRole, Notes) " +
                    "VALUES (@s, @id, @pId, @role, @notes);",
                    ct,
                    ("@s", SqlDbType.UniqueIdentifier, schoolId),
                    ("@id", SqlDbType.UniqueIdentifier, incidentId),
                    ("@pId", SqlDbType.UniqueIdentifier, p.PersonId),
                    ("@role", SqlDbType.VarChar, p.PartyRole),
                    ("@notes", SqlDbType.NVarChar, (object?)p.Notes?.Trim() ?? DBNull.Value));
            }
        }

        await Audit(c, t, a, schoolId, scope.Org, "incident.updated", "operations.Incident", incidentId, new { fromStatus = currentStatus, toStatus = x.Status, x.Severity }, ct);
        await t.CommitAsync(ct);

        return new { id = incidentId, status = x.Status };
    }
}
