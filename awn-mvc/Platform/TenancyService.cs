using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.AccountManagement;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.Platform;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record OrganizationInput(
    Guid? Id,
    [Required, StringLength(40)] string Code,
    [Required, StringLength(200)] string Name,
    [Required, StringLength(2)] string CountryCode,
    [Required, StringLength(20)] string Status // active, suspended, closed
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SchoolInput(
    Guid? Id,
    Guid? OrganizationId,
    [Required, StringLength(40)] string Code,
    [Required, StringLength(200)] string Name,
    [StringLength(100)] string? TimeZoneId,
    [StringLength(20)] string? DefaultCulture,
    [Required, StringLength(20)] string Status // active, suspended, closed
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record LicensePlanInput(
    Guid? Id,
    [Required, StringLength(50)] string Code,
    [Required, StringLength(160)] string Name,
    [Range(1, 100000)] int MaxSchools,
    [Range(1, 10000000)] int MaxStudents
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AssignLicenseInput(
    [Required] Guid OrganizationId,
    [Required] Guid LicensePlanId,
    [Required] DateOnly ValidFrom,
    [Required] DateOnly ValidTo,
    [Required, StringLength(20)] string Status // active, suspended, expired, cancelled
);

public sealed class TenancyService(SqlAccountStore accounts)
{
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

    private static async Task<int> ExecCommand(
        SqlConnection c,
        SqlTransaction? t,
        string sql,
        CancellationToken ct,
        params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        return await cmd.ExecuteNonQueryAsync(ct);
    }

    private static async Task LogAudit(
        SqlConnection c,
        SqlTransaction t,
        AccountSession a,
        Guid? school,
        Guid? org,
        string action,
        string entity,
        Guid id,
        object detail,
        CancellationToken ct)
    {
        await using var cmd = Command(
            c, t,
            "INSERT audit.AuditEvent (OrganizationId, SchoolId, ActorUserId, ActionCode, EntityType, EntityId, Outcome, MetadataJson, OccurredAtUtc) " +
            "VALUES (@o, @s, @u, @action, @entity, @id, 'success', @json, SYSUTCDATETIME());",
            ("@o", SqlDbType.UniqueIdentifier, (object?)org ?? DBNull.Value),
            ("@s", SqlDbType.UniqueIdentifier, (object?)school ?? DBNull.Value),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@action", SqlDbType.VarChar, action),
            ("@entity", SqlDbType.VarChar, entity),
            ("@id", SqlDbType.NVarChar, id.ToString()),
            ("@json", SqlDbType.NVarChar, System.Text.Json.JsonSerializer.Serialize(detail)));
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private static async Task EnsureTenancyPermissionAsync(SqlConnection c, SqlTransaction? t, AccountSession a, string requiredPerm, CancellationToken ct)
    {
        if (a.Role != "admin")
            throw new OperationProblem(403, "غير مصرح لك بالوصول لإدارة المؤسسات والتراخيص.");
        if (!await SqlPermissionGate.AllowsAsync(c, t, a, requiredPerm, ct))
            throw new OperationProblem(403, "غير مصرح لك بتنفيذ هذا الإجراء في إدارة المنصة والمؤسسات.");
    }

    // =========================================================================
    // 1. Overview & Platform Metrics
    // =========================================================================

    public async Task<object> GetPlatformOverview(AccountSession a, CancellationToken ct)
    {
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await EnsureTenancyPermissionAsync(c, null, a, "tenancy.read", ct);

        Guid? orgId = null;

        var orgWhere = orgId.HasValue ? "WHERE OrganizationId = @org" : "";
        var schWhere = orgId.HasValue ? "WHERE OrganizationId = @org" : "";

        var sql =
            "SELECT COUNT(*) FROM core.Organization " + orgWhere + "; " +
            "SELECT COUNT(*) FROM core.School " + schWhere + "; " +
            "SELECT COUNT(*) FROM people.StudentProfile st " +
            "JOIN core.School s ON s.SchoolId = st.SchoolId " +
            (orgId.HasValue ? "WHERE s.OrganizationId = @org; " : "; ") +
            "SELECT COUNT(*) FROM core.OrganizationLicense l " +
            "WHERE l.Status = 'active' " +
            (orgId.HasValue ? "AND l.OrganizationId = @org; " : ";");

        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        if (orgId.HasValue)
            cmd.Parameters.Add(new SqlParameter("@org", SqlDbType.UniqueIdentifier) { Value = orgId.Value });

        await using var r = await cmd.ExecuteReaderAsync(ct);
        var totalOrgs = 0;
        var totalSchools = 0;
        var totalStudents = 0;
        var activeLicenses = 0;

        if (await r.ReadAsync(ct)) totalOrgs = r.GetInt32(0);
        if (await r.NextResultAsync(ct) && await r.ReadAsync(ct)) totalSchools = r.GetInt32(0);
        if (await r.NextResultAsync(ct) && await r.ReadAsync(ct)) totalStudents = r.GetInt32(0);
        if (await r.NextResultAsync(ct) && await r.ReadAsync(ct)) activeLicenses = r.GetInt32(0);

        return new
        {
            totalOrgs,
            totalSchools,
            totalStudents,
            activeLicenses,
            role = a.Role
        };
    }

    // =========================================================================
    // 2. Organizations (المؤسسات التعليمية ومجموعات المدارس)
    // =========================================================================

    public async Task<object> GetOrganizations(AccountSession a, string? status, int offset = 0, int limit = 50, CancellationToken ct = default)
    {
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await EnsureTenancyPermissionAsync(c, null, a, "tenancy.read", ct);

        var where = "WHERE 1=1 ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@lim", SqlDbType.Int, Math.Clamp(limit, 1, 100)),
            ("@off", SqlDbType.Int, Math.Max(0, offset))
        };


        if (!string.IsNullOrWhiteSpace(status))
        {
            where += "AND o.Status = @st ";
            ps.Add(("@st", SqlDbType.VarChar, status));
        }

        var sql =
            "SELECT o.OrganizationId AS id, o.Code AS code, o.Name AS name, " +
            "o.CountryCode AS countryCode, o.Status AS status, o.CreatedAtUtc AS createdAt, " +
            "(SELECT COUNT(*) FROM core.School s WHERE s.OrganizationId = o.OrganizationId) AS schoolsCount, " +
            "(SELECT COUNT(*) FROM people.StudentProfile st JOIN core.School s ON s.SchoolId = st.SchoolId WHERE s.OrganizationId = o.OrganizationId) AS studentsCount, " +
            "p.Name AS activePlanName, l.ValidTo AS licenseExpiresOn " +
            "FROM core.Organization o " +
            "OUTER APPLY (SELECT TOP 1 * FROM core.OrganizationLicense l WHERE l.OrganizationId = o.OrganizationId AND l.Status = 'active' ORDER BY l.ValidTo DESC) l " +
            "LEFT JOIN core.LicensePlan p ON p.LicensePlanId = l.LicensePlanId " +
            where +
            "ORDER BY o.Name " +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            "SELECT COUNT(*) AS total FROM core.Organization o " + where + ";";

        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (n, t, v) in ps)
            cmd.Parameters.Add(new SqlParameter(n, t) { Value = v });

        await using var r = await cmd.ExecuteReaderAsync(ct);
        var records = new List<Dictionary<string, object?>>();
        while (await r.ReadAsync(ct))
        {
            records.Add(new Dictionary<string, object?>
            {
                ["id"] = r.GetGuid(0),
                ["code"] = r.GetString(1),
                ["name"] = r.GetString(2),
                ["countryCode"] = r.GetString(3),
                ["status"] = r.GetString(4),
                ["createdAt"] = DateTime.SpecifyKind(r.GetDateTime(5), DateTimeKind.Utc),
                ["schoolsCount"] = r.GetInt32(6),
                ["studentsCount"] = r.GetInt32(7),
                ["activePlanName"] = r.IsDBNull(8) ? null : r.GetString(8),
                ["licenseExpiresOn"] = r.IsDBNull(9) ? null : r.GetDateTime(9).ToString("yyyy-MM-dd")
            });
        }

        var total = 0;
        if (await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        return new { records, total, offset, limit };
    }

    public async Task<object> SaveOrganization(AccountSession a, OrganizationInput x, CancellationToken ct)
    {
        Text(x.Code, 40, "رمز المؤسسة");
        Text(x.Name, 200, "اسم المؤسسة");

        if (x.CountryCode.Length != 2)
            throw new OperationProblem(400, "رمز الدولة يجب أن يتكون من حرفين ISO (مثال: JO, SA, AE).");

        if (x.Status is not ("active" or "suspended" or "closed"))
            throw new OperationProblem(400, "حالة المؤسسة غير صالحة.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await EnsureTenancyPermissionAsync(c, t, a, x.Id.HasValue ? "tenancy.manage" : "platform.manage", ct);

        Guid orgId;
        var country = x.CountryCode.ToUpperInvariant();

        if (x.Id.HasValue)
        {
            orgId = x.Id.Value;

            var rows = await ExecCommand(
                c, t,
                "UPDATE core.Organization SET " +
                "Code = @code, Name = @name, CountryCode = @cc, Status = @st " +
                "WHERE OrganizationId = @id;",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, orgId),
                ("@code", SqlDbType.NVarChar, x.Code.Trim()),
                ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                ("@cc", SqlDbType.Char, country),
                ("@st", SqlDbType.VarChar, x.Status));

            if (rows == 0)
                throw new OperationProblem(404, "المؤسسة غير موجودة.");

            await LogAudit(c, t, a, null, orgId, "core.organization.updated", "core.Organization", orgId, new { x.Code, x.Name, x.Status }, ct);
        }
        else
        {
            if (a.Role != "admin")
                throw new OperationProblem(403, "إضافة مؤسسات جديدة من صلاحيات مالك المنصة فقط.");

            orgId = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT core.Organization (OrganizationId, Code, Name, CountryCode, Status, CreatedAtUtc) " +
                "VALUES (@id, @code, @name, @cc, @st, SYSUTCDATETIME());",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, orgId),
                ("@code", SqlDbType.NVarChar, x.Code.Trim()),
                ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                ("@cc", SqlDbType.Char, country),
                ("@st", SqlDbType.VarChar, x.Status));

            await LogAudit(c, t, a, null, orgId, "core.organization.created", "core.Organization", orgId, new { x.Code, x.Name, x.Status }, ct);
        }

        await t.CommitAsync(ct);
        return new { id = orgId, code = x.Code };
    }

    // =========================================================================
    // 3. Schools (إدارة المدارس والفروع)
    // =========================================================================

    public async Task<object> GetSchools(AccountSession a, Guid? orgId, string? status, int offset = 0, int limit = 50, CancellationToken ct = default)
    {
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await EnsureTenancyPermissionAsync(c, null, a, "tenancy.read", ct);

        var where = "WHERE 1=1 ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@lim", SqlDbType.Int, Math.Clamp(limit, 1, 100)),
            ("@off", SqlDbType.Int, Math.Max(0, offset))
        };

        var targetOrg = orgId;
        if (targetOrg.HasValue)
        {
            where += "AND s.OrganizationId = @org ";
            ps.Add(("@org", SqlDbType.UniqueIdentifier, targetOrg.Value));
        }

        if (!string.IsNullOrWhiteSpace(status))
        {
            where += "AND s.Status = @st ";
            ps.Add(("@st", SqlDbType.VarChar, status));
        }

        var sql =
            "SELECT s.SchoolId AS id, s.OrganizationId AS organizationId, o.Name AS organizationName, " +
            "s.Code AS code, s.Name AS name, s.TimeZoneId AS timeZoneId, s.DefaultCulture AS defaultCulture, " +
            "s.Status AS status, s.CreatedAtUtc AS createdAt, " +
            "(SELECT COUNT(*) FROM people.StudentProfile st WHERE st.SchoolId = s.SchoolId) AS studentsCount, " +
            "(SELECT COUNT(*) FROM people.EmployeeProfile emp WHERE emp.SchoolId = s.SchoolId AND emp.EmploymentStatus = 'active') AS employeesCount " +
            "FROM core.School s " +
            "JOIN core.Organization o ON o.OrganizationId = s.OrganizationId " +
            where +
            "ORDER BY s.Name " +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            "SELECT COUNT(*) AS total FROM core.School s " + where + ";";

        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (n, t, v) in ps)
            cmd.Parameters.Add(new SqlParameter(n, t) { Value = v });

        await using var r = await cmd.ExecuteReaderAsync(ct);
        var records = new List<Dictionary<string, object?>>();
        while (await r.ReadAsync(ct))
        {
            records.Add(new Dictionary<string, object?>
            {
                ["id"] = r.GetGuid(0),
                ["organizationId"] = r.GetGuid(1),
                ["organizationName"] = r.GetString(2),
                ["code"] = r.GetString(3),
                ["name"] = r.GetString(4),
                ["timeZoneId"] = r.GetString(5),
                ["defaultCulture"] = r.GetString(6),
                ["status"] = r.GetString(7),
                ["createdAt"] = DateTime.SpecifyKind(r.GetDateTime(8), DateTimeKind.Utc),
                ["studentsCount"] = r.GetInt32(9),
                ["employeesCount"] = r.GetInt32(10)
            });
        }

        var total = 0;
        if (await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        return new { records, total, offset, limit };
    }

    public async Task<object> SaveSchool(AccountSession a, SchoolInput x, CancellationToken ct)
    {
        Text(x.Code, 40, "رمز المدرسة");
        Text(x.Name, 200, "اسم المدرسة");

        if (x.Status is not ("active" or "suspended" or "closed"))
            throw new OperationProblem(400, "حالة المدرسة غير صالحة.");

        var orgId = x.OrganizationId ?? a.OrganizationId;
        if (!orgId.HasValue)
            throw new OperationProblem(400, "المؤسسة التابعة للمدرسة مطلوبة.");

        var timeZone = string.IsNullOrWhiteSpace(x.TimeZoneId) ? "Asia/Amman" : x.TimeZoneId.Trim();
        var culture = string.IsNullOrWhiteSpace(x.DefaultCulture) ? "ar-JO" : x.DefaultCulture.Trim();

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await EnsureTenancyPermissionAsync(c, t, a, "tenancy.manage", ct);

        Guid schoolId;
        if (x.Id.HasValue)
        {
            schoolId = x.Id.Value;
            var rows = await ExecCommand(
                c, t,
                "UPDATE core.School SET " +
                "Code = @code, Name = @name, TimeZoneId = @tz, DefaultCulture = @cult, Status = @st " +
                "WHERE SchoolId = @id AND OrganizationId = @org;",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, schoolId),
                ("@org", SqlDbType.UniqueIdentifier, orgId.Value),
                ("@code", SqlDbType.NVarChar, x.Code.Trim()),
                ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                ("@tz", SqlDbType.NVarChar, timeZone),
                ("@cult", SqlDbType.NVarChar, culture),
                ("@st", SqlDbType.VarChar, x.Status));

            if (rows == 0)
                throw new OperationProblem(404, "المدرسة غير موجودة أو لا تتبع لهذه المؤسسة.");

            await LogAudit(c, t, a, schoolId, orgId.Value, "core.school.updated", "core.School", schoolId, new { x.Code, x.Name, x.Status }, ct);
        }
        else
        {
            schoolId = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT core.School (SchoolId, OrganizationId, Code, Name, TimeZoneId, DefaultCulture, Status, CreatedAtUtc) " +
                "VALUES (@id, @org, @code, @name, @tz, @cult, @st, SYSUTCDATETIME());",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, schoolId),
                ("@org", SqlDbType.UniqueIdentifier, orgId.Value),
                ("@code", SqlDbType.NVarChar, x.Code.Trim()),
                ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                ("@tz", SqlDbType.NVarChar, timeZone),
                ("@cult", SqlDbType.NVarChar, culture),
                ("@st", SqlDbType.VarChar, x.Status));

            // H5: a new school starts with standard behavior categories and salary components.
            await ExecCommand(c, t, "EXEC core.SeedSchoolReferenceData @SchoolId = @id;", ct, ("@id", SqlDbType.UniqueIdentifier, schoolId));
            await LogAudit(c, t, a, schoolId, orgId.Value, "core.school.created", "core.School", schoolId, new { x.Code, x.Name, x.Status }, ct);
        }

        // The organisation's licence as it stands: no licence configured is evaluation mode (see core.AssertOrganizationLicense).
        var licence = await QueryRows(c, t,
            "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM core.OrganizationLicense WHERE OrganizationId = @org) THEN 'evaluation' " +
            "WHEN EXISTS (SELECT 1 FROM core.OrganizationLicense WHERE OrganizationId = @org AND Status = 'active' AND CONVERT(date, SYSUTCDATETIME()) BETWEEN ValidFrom AND ValidTo) THEN 'active' " +
            "ELSE 'inactive' END AS state;", ct, ("@org", SqlDbType.UniqueIdentifier, orgId.Value));
        await t.CommitAsync(ct);
        return new { id = schoolId, code = x.Code, licenseState = (string)licence[0]["state"]! };
    }

    // =========================================================================
    // 4. Licensing & Plans (التراخيص والخطط ومحددات الطاقة الاستيعابية)
    // =========================================================================

    public async Task<object> GetLicensePlans(AccountSession a, CancellationToken ct)
    {
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await EnsureTenancyPermissionAsync(c, null, a, "tenancy.read", ct);

        var rows = await QueryRows(
            c, null,
            "SELECT LicensePlanId AS id, Code AS code, Name AS name, " +
            "MaximumSchools AS maxSchools, MaximumStudents AS maxStudents " +
            "FROM core.LicensePlan ORDER BY MaximumSchools, MaximumStudents;",
            ct);

        return new { records = rows };
    }

    /// <summary>H6: the platform owner defines the plans that licenses are issued from.</summary>
    public async Task<object> SaveLicensePlan(AccountSession a, LicensePlanInput x, CancellationToken ct)
    {
        RequirePlatformOwner(a);
        var code = x.Code.Trim();
        if (!System.Text.RegularExpressions.Regex.IsMatch(code, "^[a-z0-9_-]{2,50}$"))
            throw new OperationProblem(400, "رمز الخطة: أحرف إنجليزية صغيرة وأرقام و_ أو - فقط.");
        if (string.IsNullOrWhiteSpace(x.Name))
            throw new OperationProblem(400, "اكتب اسم الخطة.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await EnsureTenancyPermissionAsync(c, t, a, "platform.manage", ct);
        if ((await QueryRows(c, t, "SELECT 1 FROM core.LicensePlan WITH (UPDLOCK, HOLDLOCK) WHERE Code = @code AND (@id IS NULL OR LicensePlanId <> @id);", ct,
                ("@code", SqlDbType.NVarChar, code), ("@id", SqlDbType.UniqueIdentifier, x.Id))).Count > 0)
            throw new OperationProblem(409, "يوجد خطة بنفس الرمز.");

        var id = x.Id ?? Guid.NewGuid();
        try
        {
            if (x.Id is Guid existing)
            {
                // Lowering a limit below what a licensed organization already uses is refused by TR_LicensePlan_LicenseCapacity.
                var rows = await ExecCommand(c, t, "UPDATE core.LicensePlan SET Code = @code, Name = @name, MaximumSchools = @ms, MaximumStudents = @mst WHERE LicensePlanId = @id;", ct,
                    ("@id", SqlDbType.UniqueIdentifier, existing), ("@code", SqlDbType.NVarChar, code), ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                    ("@ms", SqlDbType.Int, x.MaxSchools), ("@mst", SqlDbType.Int, x.MaxStudents));
                if (rows == 0) throw new OperationProblem(404, "خطة الترخيص غير موجودة.");
            }
            else
                await ExecCommand(c, t, "INSERT core.LicensePlan (LicensePlanId, Code, Name, MaximumSchools, MaximumStudents) VALUES (@id, @code, @name, @ms, @mst);", ct,
                    ("@id", SqlDbType.UniqueIdentifier, id), ("@code", SqlDbType.NVarChar, code), ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                    ("@ms", SqlDbType.Int, x.MaxSchools), ("@mst", SqlDbType.Int, x.MaxStudents));
        }
        catch (SqlException e) when (e.Number >= 50000)
        {
            throw new OperationProblem(409, "الحدود الجديدة أقل مما تستخدمه مؤسسة مرخصة بهذه الخطة.");
        }
        await LogAudit(c, t, a, null, null, x.Id is null ? "core.license.plan.created" : "core.license.plan.updated", "core.LicensePlan", id, new { code, x.Name, x.MaxSchools, x.MaxStudents }, ct);
        await t.CommitAsync(ct);
        return new { id, code };
    }

    private static void RequirePlatformOwner(AccountSession a)
    {
        if (!AdminAccountManagement.CanManage(a))
            throw new OperationProblem(403, "خطط التراخيص ومنحها مقتصرة على مالك المنصة.");
    }

    public async Task<object> GetOrganizationLicenses(AccountSession a, Guid? orgId, CancellationToken ct)
    {
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await EnsureTenancyPermissionAsync(c, null, a, "tenancy.read", ct);

        var targetOrg = orgId;
        var where = targetOrg.HasValue ? "WHERE ol.OrganizationId = @org " : "";

        var sql =
            "SELECT ol.OrganizationLicenseId AS id, ol.OrganizationId AS organizationId, o.Name AS organizationName, " +
            "ol.LicensePlanId AS planId, lp.Code AS planCode, lp.Name AS planName, " +
            "lp.MaximumSchools AS maxSchools, lp.MaximumStudents AS maxStudents, " +
            "ol.ValidFrom AS validFrom, ol.ValidTo AS validTo, ol.Status AS status, " +
            "(SELECT COUNT(*) FROM core.School s WHERE s.OrganizationId = ol.OrganizationId) AS currentSchools, " +
            "(SELECT COUNT(*) FROM people.StudentProfile st JOIN core.School s ON s.SchoolId = st.SchoolId WHERE s.OrganizationId = ol.OrganizationId) AS currentStudents " +
            "FROM core.OrganizationLicense ol " +
            "JOIN core.Organization o ON o.OrganizationId = ol.OrganizationId " +
            "JOIN core.LicensePlan lp ON lp.LicensePlanId = ol.LicensePlanId " +
            where +
            "ORDER BY ol.ValidTo DESC;";

        List<(string, SqlDbType, object?)> ps = [];
        if (targetOrg.HasValue)
            ps.Add(("@org", SqlDbType.UniqueIdentifier, targetOrg.Value));

        var rows = await QueryRows(c, null, sql, ct, ps.ToArray());
        return new { records = rows };
    }

    public async Task<object> AssignLicense(AccountSession a, AssignLicenseInput x, CancellationToken ct)
    {
        // An organization's own administrator must not license their own organization.
        RequirePlatformOwner(a);

        if (x.ValidTo < x.ValidFrom)
            throw new OperationProblem(400, "تاريخ انتهاء الترخيص يجب أن يلي تاريخ بدئه.");

        if (x.Status is not ("active" or "suspended" or "expired" or "cancelled"))
            throw new OperationProblem(400, "حالة الترخيص غير صالحة.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await EnsureTenancyPermissionAsync(c, t, a, "platform.manage", ct);

        // Check if plan exists
        var planExists = await QueryRows(
            c, t,
            "SELECT 1 FROM core.LicensePlan WHERE LicensePlanId = @p;",
            ct,
            ("@p", SqlDbType.UniqueIdentifier, x.LicensePlanId));

        if (planExists.Count == 0)
            throw new OperationProblem(404, "خطة الترخيص غير موجودة.");

        var licenseId = Guid.NewGuid();
        await ExecCommand(
            c, t,
            "INSERT core.OrganizationLicense (OrganizationLicenseId, OrganizationId, LicensePlanId, ValidFrom, ValidTo, Status) " +
            "VALUES (@id, @org, @plan, @from, @to, @st);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, licenseId),
            ("@org", SqlDbType.UniqueIdentifier, x.OrganizationId),
            ("@plan", SqlDbType.UniqueIdentifier, x.LicensePlanId),
            ("@from", SqlDbType.Date, x.ValidFrom.ToDateTime(TimeOnly.MinValue)),
            ("@to", SqlDbType.Date, x.ValidTo.ToDateTime(TimeOnly.MinValue)),
            ("@st", SqlDbType.VarChar, x.Status));

        await LogAudit(c, t, a, null, x.OrganizationId, "core.license.assigned", "core.OrganizationLicense", licenseId, new { x.LicensePlanId, x.ValidFrom, x.ValidTo }, ct);
        await t.CommitAsync(ct);

        return new { id = licenseId, organizationId = x.OrganizationId, status = x.Status };
    }
}
