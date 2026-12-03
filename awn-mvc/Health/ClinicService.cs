using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.AccountManagement;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.Health;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record MedicalProfileInput(
    Guid? Id,
    [Required] Guid StudentId,
    [StringLength(2000)] string? Allergies,
    [StringLength(2000)] string? ChronicConditions,
    [StringLength(3000)] string? EmergencyPlan,
    [Required, StringLength(300)] string EmergencyContact
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CreateClinicEncounterInput(
    [Required] Guid StudentId,
    DateTime? OccurredAtUtc,
    [StringLength(2000)] string? Symptoms,
    [StringLength(2000)] string? Assessment,
    [StringLength(2000)] string? ActionTaken,
    bool RestrictedFlag = false
);

public sealed class ClinicService(SqlAccountStore accounts)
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

    // =========================================================================
    // 0. Options / Lookups
    // =========================================================================

    public async Task<object> GetOptions(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "clinic.read", ct);

        var students = await QueryRows(
            c, null,
            "SELECT sp.StudentId AS id, sp.StudentNumber AS code, CONCAT(p.GivenName, N' ', p.FamilyName) AS name " +
            "FROM people.StudentProfile sp " +
            "JOIN people.Person p ON p.PersonId = sp.PersonId " +
            "WHERE sp.SchoolId = @s " +
            "ORDER BY p.FamilyName, p.GivenName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        return new { students };
    }

    // =========================================================================
    // 1. Student Medical Profiles (الملفات الطبية للطلبة)
    // =========================================================================

    public async Task<object> GetMedicalProfiles(
        AccountSession a,
        Guid school,
        string? search,
        int offset = 0,
        int limit = 50,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "clinic.read", ct);

        var where = "WHERE mp.SchoolId = @s ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@lim", SqlDbType.Int, Math.Clamp(limit, 1, 100)),
            ("@off", SqlDbType.Int, Math.Max(0, offset))
        };

        if (!string.IsNullOrWhiteSpace(search))
        {
            where += "AND (p.GivenName LIKE @q OR p.FamilyName LIKE @q OR sp.StudentNumber LIKE @q) ";
            ps.Add(("@q", SqlDbType.NVarChar, "%" + search.Trim() + "%"));
        }

        var sql =
            "SELECT mp.StudentMedicalProfileId AS id, mp.StudentId AS studentId, " +
            "sp.StudentNumber AS studentNumber, CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName, " +
            "mp.Allergies AS allergies, mp.ChronicConditions AS chronicConditions, " +
            "mp.EmergencyPlan AS emergencyPlan, mp.EmergencyContact AS emergencyContact, " +
            "mp.UpdatedAtUtc AS updatedAt " +
            "FROM health.StudentMedicalProfile mp " +
            "JOIN people.StudentProfile sp ON sp.SchoolId = mp.SchoolId AND sp.StudentId = mp.StudentId " +
            "JOIN people.Person p ON p.PersonId = sp.PersonId " +
            where +
            "ORDER BY p.FamilyName, p.GivenName " +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            "SELECT COUNT(*) AS total FROM health.StudentMedicalProfile mp " +
            "JOIN people.StudentProfile sp ON sp.SchoolId = mp.SchoolId AND sp.StudentId = mp.StudentId " +
            "JOIN people.Person p ON p.PersonId = sp.PersonId " +
            where + ";";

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
                ["studentId"] = r.GetGuid(1),
                ["studentNumber"] = r.GetString(2),
                ["studentName"] = r.GetString(3),
                ["allergies"] = r.IsDBNull(4) ? null : r.GetString(4),
                ["chronicConditions"] = r.IsDBNull(5) ? null : r.GetString(5),
                ["emergencyPlan"] = r.IsDBNull(6) ? null : r.GetString(6),
                ["emergencyContact"] = r.GetString(7),
                ["updatedAt"] = DateTime.SpecifyKind(r.GetDateTime(8), DateTimeKind.Utc)
            });
        }

        var total = 0;
        if (await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        return new { records, total, offset, limit };
    }

    public async Task<object> GetStudentMedicalProfile(AccountSession a, Guid school, Guid studentId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "clinic.read", ct);

        var rows = await QueryRows(
            c, null,
            "SELECT mp.StudentMedicalProfileId AS id, mp.StudentId AS studentId, " +
            "sp.StudentNumber AS studentNumber, CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName, " +
            "mp.Allergies AS allergies, mp.ChronicConditions AS chronicConditions, " +
            "mp.EmergencyPlan AS emergencyPlan, mp.EmergencyContact AS emergencyContact, " +
            "mp.UpdatedAtUtc AS updatedAt " +
            "FROM health.StudentMedicalProfile mp " +
            "JOIN people.StudentProfile sp ON sp.SchoolId = mp.SchoolId AND sp.StudentId = mp.StudentId " +
            "JOIN people.Person p ON p.PersonId = sp.PersonId " +
            "WHERE mp.SchoolId = @s AND mp.StudentId = @std;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@std", SqlDbType.UniqueIdentifier, studentId));

        if (rows.Count == 0)
            return new { profile = (object?)null };

        return new { profile = rows[0] };
    }

    public async Task<object> SaveMedicalProfile(AccountSession a, Guid school, MedicalProfileInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.EmergencyContact, 300, "بيانات الاتصال للطوارئ");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "clinic.manage", ct);

        // Check if profile exists for this student
        var existing = await QueryRows(
            c, t,
            "SELECT StudentMedicalProfileId FROM health.StudentMedicalProfile WITH (UPDLOCK, HOLDLOCK) " +
            "WHERE SchoolId = @s AND StudentId = @std;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@std", SqlDbType.UniqueIdentifier, x.StudentId));

        Guid profileId;
        var now = DateTime.UtcNow;

        if (existing.Count > 0)
        {
            profileId = (Guid)existing[0]["StudentMedicalProfileId"]!;
            await ExecCommand(
                c, t,
                "UPDATE health.StudentMedicalProfile SET " +
                "Allergies = @alg, ChronicConditions = @chr, EmergencyPlan = @plan, " +
                "EmergencyContact = @emg, UpdatedByUserId = @u, UpdatedAtUtc = @now " +
                "WHERE SchoolId = @s AND StudentMedicalProfileId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, profileId),
                ("@alg", SqlDbType.NVarChar, (object?)x.Allergies?.Trim() ?? DBNull.Value),
                ("@chr", SqlDbType.NVarChar, (object?)x.ChronicConditions?.Trim() ?? DBNull.Value),
                ("@plan", SqlDbType.NVarChar, (object?)x.EmergencyPlan?.Trim() ?? DBNull.Value),
                ("@emg", SqlDbType.NVarChar, x.EmergencyContact.Trim()),
                ("@u", SqlDbType.UniqueIdentifier, a.Id),
                ("@now", SqlDbType.DateTime2, now));

            await Audit(c, t, a, schoolId, scope.Org, "health.profile.updated", "health.StudentMedicalProfile", profileId, new { x.StudentId }, ct);
        }
        else
        {
            profileId = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT health.StudentMedicalProfile (StudentMedicalProfileId, SchoolId, StudentId, Allergies, ChronicConditions, EmergencyPlan, EmergencyContact, UpdatedByUserId, UpdatedAtUtc) " +
                "VALUES (@id, @s, @std, @alg, @chr, @plan, @emg, @u, @now);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, profileId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@std", SqlDbType.UniqueIdentifier, x.StudentId),
                ("@alg", SqlDbType.NVarChar, (object?)x.Allergies?.Trim() ?? DBNull.Value),
                ("@chr", SqlDbType.NVarChar, (object?)x.ChronicConditions?.Trim() ?? DBNull.Value),
                ("@plan", SqlDbType.NVarChar, (object?)x.EmergencyPlan?.Trim() ?? DBNull.Value),
                ("@emg", SqlDbType.NVarChar, x.EmergencyContact.Trim()),
                ("@u", SqlDbType.UniqueIdentifier, a.Id),
                ("@now", SqlDbType.DateTime2, now));

            await Audit(c, t, a, schoolId, scope.Org, "health.profile.created", "health.StudentMedicalProfile", profileId, new { x.StudentId }, ct);
        }

        await t.CommitAsync(ct);
        return new { id = profileId, studentId = x.StudentId, updatedAt = now };
    }

    // =========================================================================
    // 2. Clinic Encounters & Visits (زيارات وسجلات العيادة المدرسية)
    // =========================================================================

    public async Task<object> GetEncounters(
        AccountSession a,
        Guid school,
        Guid? studentId,
        DateOnly? date,
        string? cursor = null,
        int offset = 0,
        int limit = 50,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        offset = Math.Max(0, offset);
        limit = Math.Clamp(limit, 1, 100);
        var page = Keyset.Parse($"clinic.encounters|{schoolId}|{a.Role}|{studentId}|{date:yyyy-MM-dd}", cursor, offset, limit,
            new KeyColumn("ce.OccurredAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("ce.ClinicEncounterId", SqlDbType.UniqueIdentifier, true));
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "clinic.read", ct);

        var where = "WHERE ce.SchoolId = @s ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@lim", SqlDbType.Int, page.Fetch),
            ("@off", SqlDbType.Int, offset)
        };

        if (studentId.HasValue)
        {
            where += "AND ce.StudentId = @std ";
            ps.Add(("@std", SqlDbType.UniqueIdentifier, studentId.Value));
        }

        if (date.HasValue)
        {
            where += "AND CAST(ce.OccurredAtUtc AS date) = @dt ";
            ps.Add(("@dt", SqlDbType.Date, date.Value.ToDateTime(TimeOnly.MinValue)));
        }

        // A restricted visit shows its symptoms, assessment and action only to the clinician who recorded it, the
        // principal and the full admin. Everyone else with clinic.read (the services department, for buses and
        // emergencies) sees that a restricted visit happened, not what it was.
        var seesRestricted = a.Role is "principal"
            || (a.Role is "admin" && (await SqlPermissionGate.DepartmentsAsync(c, null, a, ct)).Contains("all"));
        ps.Add(("@seeAll", SqlDbType.Bit, seesRestricted));
        ps.Add(("@me", SqlDbType.UniqueIdentifier, a.Id));
        const string hidden = "CASE WHEN ce.RestrictedFlag = 1 AND @seeAll = 0 AND ce.ClinicianUserId <> @me THEN N'[سجل طبي محمي بالسرية]' ELSE ";

        var sql =
            "SELECT ce.ClinicEncounterId AS id, ce.StudentId AS studentId, " +
            "sp.StudentNumber AS studentNumber, CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName, " +
            "ce.OccurredAtUtc AS occurredAt, " +
            hidden + "ce.Symptoms END AS symptoms, " + hidden + "ce.Assessment END AS assessment, " +
            hidden + "ce.ActionTaken END AS actionTaken, ce.RestrictedFlag AS restrictedFlag, " +
            "COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(cp.GivenName, N' ', cp.FamilyName))), N''), u.Username) AS clinicianName" + page.Select + " " +
            "FROM health.ClinicEncounter ce " +
            "JOIN people.StudentProfile sp ON sp.SchoolId = ce.SchoolId AND sp.StudentId = ce.StudentId " +
            "JOIN people.Person p ON p.PersonId = sp.PersonId " +
            "JOIN security.UserAccount u ON u.UserId = ce.ClinicianUserId " +
            "LEFT JOIN people.Person cp ON cp.PersonId = u.PersonId " +
            where + page.Where +
            page.OrderBy +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            (page.HasCursor ? "" : "SELECT COUNT(*) AS total FROM health.ClinicEncounter ce " + where + ";");

        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (n, t, v) in ps.Concat(page.Parameters))
            cmd.Parameters.Add(new SqlParameter(n, t) { Value = v ?? DBNull.Value });

        await using var r = await cmd.ExecuteReaderAsync(ct);
        var records = new List<Dictionary<string, object?>>();
        while (await r.ReadAsync(ct))
        {
            records.Add(new Dictionary<string, object?>
            {
                ["id"] = r.GetGuid(0),
                ["studentId"] = r.GetGuid(1),
                ["studentNumber"] = r.GetString(2),
                ["studentName"] = r.GetString(3),
                ["occurredAt"] = DateTime.SpecifyKind(r.GetDateTime(4), DateTimeKind.Utc),
                ["symptoms"] = r.IsDBNull(5) ? null : r.GetString(5),
                ["assessment"] = r.IsDBNull(6) ? null : r.GetString(6),
                ["actionTaken"] = r.IsDBNull(7) ? null : r.GetString(7),
                ["restrictedFlag"] = r.GetBoolean(8),
                ["clinicianName"] = r.GetString(9),
                ["__k0"] = r.GetDateTime(10),
                ["__k1"] = r.GetGuid(11)
            });
        }

        int? total = null;
        if (!page.HasCursor && await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        var (pageRecords, nextCursor) = page.Page(records);
        return new { records = pageRecords, total, offset, limit, nextCursor };
    }

    public async Task<object> CreateEncounter(AccountSession a, Guid school, CreateClinicEncounterInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        var occurredAt = x.OccurredAtUtc ?? DateTime.UtcNow;

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "clinic.manage", ct);

        var encounterId = Guid.NewGuid();
        var now = DateTime.UtcNow;

        await ExecCommand(
            c, t,
            "INSERT health.ClinicEncounter (ClinicEncounterId, SchoolId, StudentId, ClinicianUserId, OccurredAtUtc, Symptoms, Assessment, ActionTaken, RestrictedFlag, CreatedAtUtc) " +
            "VALUES (@id, @s, @std, @u, @occ, @sym, @asm, @act, @rst, @now);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, encounterId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@std", SqlDbType.UniqueIdentifier, x.StudentId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@occ", SqlDbType.DateTime2, occurredAt),
            ("@sym", SqlDbType.NVarChar, (object?)x.Symptoms?.Trim() ?? DBNull.Value),
            ("@asm", SqlDbType.NVarChar, (object?)x.Assessment?.Trim() ?? DBNull.Value),
            ("@act", SqlDbType.NVarChar, (object?)x.ActionTaken?.Trim() ?? DBNull.Value),
            ("@rst", SqlDbType.Bit, x.RestrictedFlag),
            ("@now", SqlDbType.DateTime2, now));

        await Audit(c, t, a, schoolId, scope.Org, "health.encounter.created", "health.ClinicEncounter", encounterId, new { x.StudentId, x.RestrictedFlag }, ct);
        await t.CommitAsync(ct);

        return new { id = encounterId, studentId = x.StudentId, occurredAt };
    }
}
