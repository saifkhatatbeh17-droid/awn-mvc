using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.Admissions;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ApplicantPersonInput(
    [Required, StringLength(100)] string GivenName,
    [StringLength(100)] string? MiddleName,
    [Required, StringLength(100)] string FamilyName,
    DateOnly? DateOfBirth,
    [StringLength(254), EmailAddress] string? PrimaryEmail,
    [StringLength(30)] string? PrimaryPhone
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CreateApplicationInput(
    [Required] Guid SchoolYearId,
    [Required] Guid DesiredGradeLevelId,
    Guid? ExistingPersonId,
    ApplicantPersonInput? NewApplicant,
    [Required, StringLength(80)] string ApplicationNumber,
    [Required, StringLength(20)] string InitialStatus, // draft, submitted
    ApplicationGuardianInput? Guardian = null
);

/// <summary>The child's guardian: an existing guardian of the school (a sibling's parent) or a new person.</summary>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ApplicationGuardianInput(
    Guid? ExistingGuardianId,
    ApplicantPersonInput? NewGuardian,
    [Required, StringLength(20)] string Relationship // father, mother, guardian, grandparent, sibling, other
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ApplicationDecisionInput(
    [Required, StringLength(20)] string Decision, // under_review, waitlisted, accepted, rejected, withdrawn
    [StringLength(1000)] string? Reason
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record EnrollApplicationInput(
    [StringLength(50)] string? StudentNumber,
    [Required] Guid ClassId,
    [Required] DateOnly StartDate,
    [StringLength(50)] string? GuardianUsername = null // creates the guardian's parent account when given
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record VisitorArrivalInput(
    [Required, StringLength(200)] string VisitorName,
    [Required, StringLength(1000)] string Purpose,
    [Required] Guid HostEmployeeId,
    DateTime? ArrivedAtUtc
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record VisitorDepartureInput(
    DateTime? DepartedAtUtc
);

public sealed class AdmissionsService(SqlAccountStore accounts, awn_mvc.AccountManagement.AdminAccountManagement accountManagement)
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
    // 1. Lookups & Options
    // =========================================================================

    public async Task<object> GetOptions(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "admissions.read", ct);

        var years = await QueryRows(
            c, null,
            "SELECT SchoolYearId AS id, Name AS name, StartDate AS startDate, EndDate AS endDate, Status AS status " +
            "FROM core.SchoolYear WHERE SchoolId = @s ORDER BY StartDate DESC;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        var grades = await QueryRows(
            c, null,
            "SELECT GradeLevelId AS id, Name AS name, SortOrder AS sortOrder " +
            "FROM academic.GradeLevel WHERE SchoolId = @s ORDER BY SortOrder;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        // Class sections an accepted applicant can be enrolled into.
        var classes = await QueryRows(
            c, null,
            "SELECT cl.ClassSectionId AS id, cl.Name AS name, cl.SchoolYearId AS yearId, cl.GradeLevelId AS gradeId, cl.Capacity AS capacity, " +
            "(SELECT COUNT(*) FROM people.StudentEnrollment en WHERE en.SchoolId = cl.SchoolId AND en.ClassSectionId = cl.ClassSectionId AND en.Status = 'active') AS enrolled " +
            "FROM academic.ClassSection cl WHERE cl.SchoolId = @s AND cl.Status = 'active' ORDER BY cl.Name;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        // Guardians already linked to this school's students or holding a parent account here (siblings' parents).
        var guardians = await QueryRows(
            c, null,
            "SELECT g.GuardianId AS id, CONCAT(p.GivenName, N' ', p.FamilyName) AS name, p.PrimaryPhone AS phone " +
            "FROM people.GuardianProfile g JOIN people.Person p ON p.PersonId = g.PersonId " +
            "WHERE EXISTS (SELECT 1 FROM people.StudentGuardian sg WHERE sg.SchoolId = @s AND sg.GuardianId = g.GuardianId AND sg.Status = 'active') " +
            "OR EXISTS (SELECT 1 FROM security.UserAccount u JOIN security.SchoolMembership m ON m.UserId = u.UserId WHERE u.PersonId = g.PersonId AND m.SchoolId = @s AND m.MemberType = 'parent' AND m.Status = 'active') " +
            "ORDER BY p.FamilyName, p.GivenName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        var employees = await QueryRows(
            c, null,
            "SELECT emp.EmployeeId AS id, CONCAT(p.GivenName, N' ', p.FamilyName) AS name, emp.EmployeeNumber AS code " +
            "FROM people.EmployeeProfile emp " +
            "JOIN people.Person p ON p.PersonId = emp.PersonId " +
            "WHERE emp.SchoolId = @s AND emp.EmploymentStatus = 'active' " +
            "ORDER BY p.FamilyName, p.GivenName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        return new
        {
            schoolYears = years,
            gradeLevels = grades,
            classes,
            guardians,
            employees
        };
    }

    // =========================================================================
    // 2. Student Applications (طلبات القبول والتسجيل للطلبة الجدد)
    // =========================================================================

    public async Task<object> GetApplications(
        AccountSession a,
        Guid school,
        string? status,
        Guid? schoolYearId,
        Guid? gradeLevelId,
        string? cursor = null,
        int offset = 0,
        int limit = 50,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        offset = Math.Max(0, offset);
        limit = Math.Clamp(limit, 1, 100);
        var page = Keyset.Parse($"admissions.applications|{schoolId}|{status}|{schoolYearId}|{gradeLevelId}", cursor, offset, limit,
            new KeyColumn("app.SubmittedAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("app.ApplicationId", SqlDbType.UniqueIdentifier, true));
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "admissions.read", ct);

        var where = "WHERE app.SchoolId = @s ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@lim", SqlDbType.Int, page.Fetch),
            ("@off", SqlDbType.Int, offset)
        };

        if (!string.IsNullOrWhiteSpace(status))
        {
            where += "AND app.Status = @st ";
            ps.Add(("@st", SqlDbType.VarChar, status));
        }

        if (schoolYearId.HasValue)
        {
            where += "AND app.SchoolYearId = @yr ";
            ps.Add(("@yr", SqlDbType.UniqueIdentifier, schoolYearId.Value));
        }

        if (gradeLevelId.HasValue)
        {
            where += "AND app.DesiredGradeLevelId = @grd ";
            ps.Add(("@grd", SqlDbType.UniqueIdentifier, gradeLevelId.Value));
        }

        var sql =
            "SELECT app.ApplicationId AS id, app.ApplicationNumber AS applicationNumber, " +
            "app.ApplicantPersonId AS applicantPersonId, CONCAT(p.GivenName, N' ', p.FamilyName) AS applicantName, " +
            "p.PrimaryPhone AS phone, p.PrimaryEmail AS email, p.DateOfBirth AS dateOfBirth, " +
            "app.SchoolYearId AS schoolYearId, sy.Name AS schoolYearName, " +
            "app.DesiredGradeLevelId AS desiredGradeLevelId, gl.Name AS gradeLevelName, " +
            "app.Status AS status, app.SubmittedAtUtc AS submittedAt" + page.Select + " " +
            "FROM admissions.Application app " +
            "JOIN people.Person p ON p.PersonId = app.ApplicantPersonId " +
            "JOIN core.SchoolYear sy ON sy.SchoolId = app.SchoolId AND sy.SchoolYearId = app.SchoolYearId " +
            "JOIN academic.GradeLevel gl ON gl.SchoolId = app.SchoolId AND gl.GradeLevelId = app.DesiredGradeLevelId " +
            where + page.Where +
            page.OrderBy +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            (page.HasCursor ? "" : "SELECT COUNT(*) AS total FROM admissions.Application app " + where + ";");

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
                ["applicationNumber"] = r.GetString(1),
                ["applicantPersonId"] = r.GetGuid(2),
                ["applicantName"] = r.GetString(3),
                ["phone"] = r.IsDBNull(4) ? null : r.GetString(4),
                ["email"] = r.IsDBNull(5) ? null : r.GetString(5),
                ["dateOfBirth"] = r.IsDBNull(6) ? null : DateOnly.FromDateTime(r.GetDateTime(6)),
                ["schoolYearId"] = r.GetGuid(7),
                ["schoolYearName"] = r.GetString(8),
                ["desiredGradeLevelId"] = r.GetGuid(9),
                ["gradeLevelName"] = r.GetString(10),
                ["status"] = r.GetString(11),
                ["submittedAt"] = r.GetDateTime(12),
                ["__k0"] = r.GetDateTime(13),
                ["__k1"] = r.GetGuid(14)
            });
        }

        int? total = null;
        if (!page.HasCursor && await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        var (pageRecords, nextCursor) = page.Page(records);
        return new { records = pageRecords, total, offset, limit, nextCursor };
    }

    public async Task<object> GetApplication(AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "admissions.read", ct);

        var appRows = await QueryRows(
            c, null,
            "SELECT app.ApplicationId AS id, app.ApplicationNumber AS applicationNumber, " +
            "app.ApplicantPersonId AS applicantPersonId, CONCAT(p.GivenName, N' ', p.FamilyName) AS applicantName, " +
            "p.GivenName AS givenName, p.FamilyName AS familyName, p.MiddleName AS middleName, " +
            "p.PrimaryPhone AS phone, p.PrimaryEmail AS email, p.DateOfBirth AS dateOfBirth, " +
            "app.SchoolYearId AS schoolYearId, sy.Name AS schoolYearName, " +
            "app.DesiredGradeLevelId AS desiredGradeLevelId, gl.Name AS gradeLevelName, " +
            "app.Status AS status, app.SubmittedAtUtc AS submittedAt, " +
            "app.GuardianRelationship AS guardianRelationship, CONCAT(gp.GivenName, N' ', gp.FamilyName) AS guardianName, " +
            "gp.PrimaryPhone AS guardianPhone, gp.PrimaryEmail AS guardianEmail, " +
            "CAST(CASE WHEN app.GuardianPersonId IS NULL THEN 0 ELSE 1 END AS bit) AS hasGuardian, " +
            "CAST(CASE WHEN EXISTS (SELECT 1 FROM security.UserAccount gu WHERE gu.PersonId = app.GuardianPersonId) THEN 1 ELSE 0 END AS bit) AS guardianHasAccount " +
            "FROM admissions.Application app " +
            "JOIN people.Person p ON p.PersonId = app.ApplicantPersonId " +
            "LEFT JOIN people.Person gp ON gp.PersonId = app.GuardianPersonId " +
            "JOIN core.SchoolYear sy ON sy.SchoolId = app.SchoolId AND sy.SchoolYearId = app.SchoolYearId " +
            "JOIN academic.GradeLevel gl ON gl.SchoolId = app.SchoolId AND gl.GradeLevelId = app.DesiredGradeLevelId " +
            "WHERE app.SchoolId = @s AND app.ApplicationId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, id));

        if (appRows.Count == 0)
            throw new OperationProblem(404, "طلب القبول غير موجود.");

        var decisions = await QueryRows(
            c, null,
            "SELECT d.ApplicationDecisionId AS id, d.Decision AS decision, d.Reason AS reason, " +
            "d.OccurredAtUtc AS occurredAt, COALESCE(NULLIF(LTRIM(CONCAT(p.GivenName, N' ', p.FamilyName)), N''), u.Username) AS decidedByName " +
            "FROM admissions.ApplicationDecision d " +
            "JOIN security.UserAccount u ON u.UserId = d.ActorUserId " +
            "LEFT JOIN people.Person p ON p.PersonId = u.PersonId " +
            "WHERE d.SchoolId = @s AND d.ApplicationId = @id " +
            "ORDER BY d.OccurredAtUtc DESC;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, id));

        return new
        {
            application = appRows[0],
            decisions
        };
    }

    public async Task<object> CreateApplication(AccountSession a, Guid school, CreateApplicationInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.ApplicationNumber, 80, "رقم طلب القبول");

        if (x.InitialStatus is not ("draft" or "submitted"))
            throw new OperationProblem(400, "الحالة الأولية لطلب القبول يجب أن تكون draft أو submitted.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "admissions.manage", ct);

        Guid personId;
        if (x.ExistingPersonId.HasValue)
        {
            personId = x.ExistingPersonId.Value;
            // People are shared across tenants, so an existing applicant must already belong to this school
            // (a student profile here or an earlier application here); otherwise another school's child could be read or enrolled.
            var pExists = await QueryRows(
                c, t,
                "SELECT 1 WHERE EXISTS (SELECT 1 FROM people.StudentProfile sp WHERE sp.SchoolId = @s AND sp.PersonId = @p) " +
                "OR EXISTS (SELECT 1 FROM admissions.Application app WHERE app.SchoolId = @s AND app.ApplicantPersonId = @p);",
                ct,
                ("@p", SqlDbType.UniqueIdentifier, personId), ("@s", SqlDbType.UniqueIdentifier, schoolId));

            if (pExists.Count == 0)
                throw new OperationProblem(404, "ملف الشخص المحدد غير معروف في هذه المدرسة.");
        }
        else if (x.NewApplicant != null)
        {
            personId = Guid.NewGuid();
            Text(x.NewApplicant.GivenName, 100, "الاسم الأول");
            Text(x.NewApplicant.FamilyName, 100, "اسم العائلة");

            await ExecCommand(
                c, t,
                "INSERT people.Person (PersonId, GivenName, MiddleName, FamilyName, DateOfBirth, PrimaryEmail, PrimaryPhone, PreferredCulture) " +
                "VALUES (@id, @given, @mid, @fam, @dob, @email, @phone, 'ar-JO');",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, personId),
                ("@given", SqlDbType.NVarChar, x.NewApplicant.GivenName.Trim()),
                ("@mid", SqlDbType.NVarChar, (object?)x.NewApplicant.MiddleName?.Trim() ?? DBNull.Value),
                ("@fam", SqlDbType.NVarChar, x.NewApplicant.FamilyName.Trim()),
                ("@dob", SqlDbType.Date, x.NewApplicant.DateOfBirth.HasValue ? x.NewApplicant.DateOfBirth.Value.ToDateTime(TimeOnly.MinValue) : DBNull.Value),
                ("@email", SqlDbType.NVarChar, (object?)x.NewApplicant.PrimaryEmail?.Trim() ?? DBNull.Value),
                ("@phone", SqlDbType.NVarChar, (object?)x.NewApplicant.PrimaryPhone?.Trim() ?? DBNull.Value));
        }
        else
        {
            throw new OperationProblem(400, "يجب تحديد بيانات مقدم الطلب (شخص موجود أو إدخال بيانات طالب جديد).");
        }

        Guid? guardianPerson = null;
        string? relationship = null;
        if (x.Guardian is { } g)
        {
            relationship = g.Relationship?.Trim();
            if (relationship is not ("father" or "mother" or "guardian" or "grandparent" or "sibling" or "other"))
                throw new OperationProblem(400, "اختر صلة ولي الأمر بالطالب.");
            if (g.ExistingGuardianId is Guid existingGuardian)
            {
                var known = await QueryRows(c, t,
                    "SELECT gp.PersonId FROM people.GuardianProfile gp WHERE gp.GuardianId = @g AND (" +
                    "EXISTS (SELECT 1 FROM people.StudentGuardian sg WHERE sg.SchoolId = @s AND sg.GuardianId = gp.GuardianId) " +
                    "OR EXISTS (SELECT 1 FROM security.UserAccount u JOIN security.SchoolMembership m ON m.UserId = u.UserId WHERE u.PersonId = gp.PersonId AND m.SchoolId = @s AND m.MemberType = 'parent'));", ct,
                    ("@g", SqlDbType.UniqueIdentifier, existingGuardian), ("@s", SqlDbType.UniqueIdentifier, schoolId));
                if (known.Count == 0)
                    throw new OperationProblem(404, "ولي الأمر المختار غير معروف في هذه المدرسة.");
                guardianPerson = (Guid)known[0]["PersonId"]!;
            }
            else if (g.NewGuardian is { } ng)
            {
                Text(ng.GivenName, 100, "الاسم الأول لولي الأمر");
                Text(ng.FamilyName, 100, "اسم عائلة ولي الأمر");
                Text(ng.PrimaryPhone, 30, "هاتف ولي الأمر");
                guardianPerson = Guid.NewGuid();
                await ExecCommand(c, t,
                    "INSERT people.Person (PersonId, GivenName, MiddleName, FamilyName, PrimaryEmail, PrimaryPhone, PreferredCulture) VALUES (@id, @given, @mid, @fam, @email, @phone, 'ar-JO');", ct,
                    ("@id", SqlDbType.UniqueIdentifier, guardianPerson), ("@given", SqlDbType.NVarChar, ng.GivenName.Trim()),
                    ("@mid", SqlDbType.NVarChar, (object?)ng.MiddleName?.Trim() ?? DBNull.Value), ("@fam", SqlDbType.NVarChar, ng.FamilyName.Trim()),
                    ("@email", SqlDbType.NVarChar, (object?)ng.PrimaryEmail?.Trim() ?? DBNull.Value), ("@phone", SqlDbType.NVarChar, ng.PrimaryPhone!.Trim()));
            }
            else
                throw new OperationProblem(400, "اختر ولي أمر معروفاً في المدرسة أو أدخل بيانات ولي أمر جديد.");
        }

        var appId = Guid.NewGuid();
        await ExecCommand(
            c, t,
            "INSERT admissions.Application (ApplicationId, SchoolId, ApplicationNumber, ApplicantPersonId, SchoolYearId, DesiredGradeLevelId, Status, SubmittedAtUtc, GuardianPersonId, GuardianRelationship) " +
            "VALUES (@id, @s, @num, @person, @yr, @grd, @st, SYSUTCDATETIME(), @gperson, @grel);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, appId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@num", SqlDbType.NVarChar, x.ApplicationNumber.Trim()),
            ("@person", SqlDbType.UniqueIdentifier, personId),
            ("@yr", SqlDbType.UniqueIdentifier, x.SchoolYearId),
            ("@grd", SqlDbType.UniqueIdentifier, x.DesiredGradeLevelId),
            ("@st", SqlDbType.VarChar, x.InitialStatus),
            ("@gperson", SqlDbType.UniqueIdentifier, guardianPerson),
            ("@grel", SqlDbType.VarChar, relationship));

        await Audit(c, t, a, schoolId, scope.Org, "admissions.application.created", "admissions.Application", appId, new { x.ApplicationNumber, personId }, ct);
        await t.CommitAsync(ct);

        return new { id = appId, applicationNumber = x.ApplicationNumber, status = x.InitialStatus };
    }

    public async Task<object> DecideApplication(AccountSession a, Guid school, Guid id, ApplicationDecisionInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        if (x.Decision is not ("under_review" or "waitlisted" or "accepted" or "rejected" or "withdrawn"))
            throw new OperationProblem(400, "قرار القبول غير صالح (under_review / waitlisted / accepted / rejected / withdrawn).");

        if (x.Decision is "rejected" or "waitlisted" && string.IsNullOrWhiteSpace(x.Reason))
            throw new OperationProblem(400, "يجب توثيق سبب القرار عند الرفض أو الإدراج في قائمة الانتظار.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "admissions.manage", ct);

        // Verify application exists and lock it
        var appRows = await QueryRows(
            c, t,
            "SELECT ApplicationId, Status FROM admissions.Application WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND ApplicationId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, id));

        if (appRows.Count == 0)
            throw new OperationProblem(404, "طلب القبول غير موجود.");

        var currentStatus = (string)appRows[0]["Status"]!;
        if (currentStatus is "enrolled" or "withdrawn")
            throw new OperationProblem(400, "لا يمكن اتخاذ قرار على طلب مسجل نهائياً أو مسحوب.");

        var decId = Guid.NewGuid();
        // Insert ApplicationDecision (trigger TR_ApplicationDecision_Workflow will automatically update Application.Status)
        await ExecCommand(
            c, t,
            "INSERT admissions.ApplicationDecision (ApplicationDecisionId, SchoolId, ApplicationId, ActorUserId, Decision, Reason, OccurredAtUtc) " +
            "VALUES (@id, @s, @appId, @u, @dec, @reason, SYSUTCDATETIME());",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, decId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@appId", SqlDbType.UniqueIdentifier, id),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@dec", SqlDbType.VarChar, x.Decision),
            ("@reason", SqlDbType.NVarChar, (object?)x.Reason?.Trim() ?? DBNull.Value));

        await Audit(c, t, a, schoolId, scope.Org, "admissions.decision.recorded", "admissions.ApplicationDecision", decId, new { applicationId = id, decision = x.Decision }, ct);
        await t.CommitAsync(ct);

        return new { id = decId, applicationId = id, status = x.Decision };
    }

    /// <summary>
    /// An accepted application becomes a student in one transaction: the student profile is created on the
    /// applicant's own person record (no second copy of the child), the student is enrolled with the regular
    /// enrolment rules, and the application is marked enrolled.
    /// </summary>
    public async Task<object> EnrollApplication(AccountSession a, Guid school, Guid id, EnrollApplicationInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "admissions.manage", ct);
        if (!await awn_mvc.AccountManagement.SqlPermissionGate.AllowsAsync(c, t, a, "profiles.students.manage", ct))
            throw new OperationProblem(403, "تسجيل الطالب يحتاج صلاحية إدارة ملفات الطلاب.");

        var app = await QueryRows(c, t,
            "SELECT ApplicantPersonId AS person, SchoolYearId AS yearId, DesiredGradeLevelId AS gradeId, Status AS status, ApplicationNumber AS number, GuardianPersonId AS guardianPerson, GuardianRelationship AS relationship " +
            "FROM admissions.Application WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND ApplicationId = @id;", ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@id", SqlDbType.UniqueIdentifier, id));
        if (app.Count == 0)
            throw new OperationProblem(404, "طلب القبول غير موجود.");
        if ((string)app[0]["status"]! != "accepted")
            throw new OperationProblem(409, (string)app[0]["status"]! == "enrolled" ? "الطالب مسجل من هذا الطلب مسبقاً." : "سجّل قرار القبول قبل تسجيل الطالب.");
        var person = (Guid)app[0]["person"]!;
        var year = (Guid)app[0]["yearId"]!;

        var section = await QueryRows(c, t,
            "SELECT ClassSectionId FROM academic.ClassSection WHERE SchoolId = @s AND ClassSectionId = @class AND SchoolYearId = @year;", ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@class", SqlDbType.UniqueIdentifier, x.ClassId), ("@year", SqlDbType.UniqueIdentifier, year));
        if (section.Count == 0)
            throw new OperationProblem(400, "اختر شعبة من السنة الدراسية المطلوبة في الطلب.");

        // A returning child already has a profile in this school: reuse it instead of creating a second one.
        var existing = await QueryRows(c, t,
            "SELECT StudentId AS id, Status AS status FROM people.StudentProfile WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND PersonId = @p;", ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@p", SqlDbType.UniqueIdentifier, person));
        Guid student;
        var created = existing.Count == 0;
        if (!created)
        {
            if ((string)existing[0]["status"]! != "active")
                throw new OperationProblem(409, "للطالب ملف غير نشط في المدرسة؛ فعّله من ملفات الطلاب ثم أعد المحاولة.");
            student = (Guid)existing[0]["id"]!;
        }
        else
        {
            var number = x.StudentNumber?.Trim();
            if (string.IsNullOrEmpty(number))
                throw new OperationProblem(400, "أدخل رقم الطالب في المدرسة.");
            if ((await QueryRows(c, t, "SELECT 1 FROM people.StudentProfile WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND StudentNumber = @n;", ct,
                    ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@n", SqlDbType.NVarChar, number))).Count > 0)
                throw new OperationProblem(409, "رقم الطالب مستخدم في هذه المدرسة.");
            student = Guid.NewGuid();
            await ExecCommand(c, t,
                "INSERT people.StudentProfile (StudentId, PersonId, SchoolId, StudentNumber, Status) VALUES (@id, @p, @s, @n, 'active');", ct,
                ("@id", SqlDbType.UniqueIdentifier, student), ("@p", SqlDbType.UniqueIdentifier, person),
                ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@n", SqlDbType.NVarChar, number));
            await Audit(c, t, a, schoolId, scope.Org, "people.students.create", "people.StudentProfile", student, new { fromApplication = id }, ct);
        }

        Guid enrollment;
        try
        {
            enrollment = await awn_mvc.Enrollments.EnrollmentService.EnrollInTransaction(c, t, a, schoolId, student, year, x.ClassId, x.StartDate,
                "تسجيل من طلب القبول " + (string)app[0]["number"]!, ct, permission: "admissions.manage");
        }
        catch (awn_mvc.Enrollments.EnrollmentProblem problem)
        {
            throw new OperationProblem(problem.Status, problem.Message);
        }

        // The guardian named on the application becomes the guardian profile and the family link, on the same person.
        object? guardianResult = null;
        if (app[0]["guardianPerson"] is Guid guardianPerson)
        {
            var profile = await QueryRows(c, t, "SELECT GuardianId FROM people.GuardianProfile WITH (UPDLOCK, HOLDLOCK) WHERE PersonId = @p;", ct,
                ("@p", SqlDbType.UniqueIdentifier, guardianPerson));
            var guardian = profile.Count > 0 ? (Guid)profile[0]["GuardianId"]! : Guid.NewGuid();
            if (profile.Count == 0)
            {
                await ExecCommand(c, t, "INSERT people.GuardianProfile (GuardianId, PersonId) VALUES (@g, @p);", ct,
                    ("@g", SqlDbType.UniqueIdentifier, guardian), ("@p", SqlDbType.UniqueIdentifier, guardianPerson));
                await Audit(c, t, a, schoolId, scope.Org, "people.guardians.create", "people.GuardianProfile", guardian, new { fromApplication = id }, ct);
            }
            string? temporaryPassword = null;
            Guid? account = null;
            var username = x.GuardianUsername?.Trim();
            if (!string.IsNullOrEmpty(username))
            {
                try
                {
                    var parentAccount = await accountManagement.CreateParentForPersonAsync(c, t, a, scope.Org, schoolId, guardianPerson, username, ct);
                    account = parentAccount.UserId;
                    temporaryPassword = parentAccount.TemporaryPassword;
                }
                catch (awn_mvc.AccountManagement.AccountProblem problem)
                {
                    throw new OperationProblem(problem.Status, problem.Message);
                }
            }
            var linked = await QueryRows(c, t,
                "SELECT 1 FROM people.StudentGuardian WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND StudentId = @st AND GuardianId = @g AND Status = 'active';", ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@st", SqlDbType.UniqueIdentifier, student), ("@g", SqlDbType.UniqueIdentifier, guardian));
            if (linked.Count == 0)
            {
                var primary = (await QueryRows(c, t,
                    "SELECT 1 FROM people.StudentGuardian WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND StudentId = @st AND IsPrimaryContact = 1 AND Status = 'active';", ct,
                    ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@st", SqlDbType.UniqueIdentifier, student))).Count == 0;
                var link = Guid.NewGuid();
                await ExecCommand(c, t,
                    "INSERT people.StudentGuardian (StudentGuardianId, SchoolId, StudentId, GuardianId, RelationshipCode, IsPrimaryContact, CanViewAttendance, CanViewGrades, CanViewFinance, ValidFrom, Status) " +
                    "VALUES (@id, @s, @st, @g, @rel, @primary, 1, 1, 1, @from, 'active');", ct,
                    ("@id", SqlDbType.UniqueIdentifier, link), ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@st", SqlDbType.UniqueIdentifier, student),
                    ("@g", SqlDbType.UniqueIdentifier, guardian), ("@rel", SqlDbType.NVarChar, (string)app[0]["relationship"]!),
                    ("@primary", SqlDbType.Bit, primary), ("@from", SqlDbType.Date, x.StartDate.ToDateTime(TimeOnly.MinValue)));
                await Audit(c, t, a, schoolId, scope.Org, "links.guardians.create", "people.StudentGuardian", link, new { fromApplication = id }, ct);
            }
            guardianResult = new { guardianId = guardian, accountId = account, username = account is null ? null : username, temporaryPassword };
        }

        await ExecCommand(c, t, "UPDATE admissions.Application SET Status = 'enrolled' WHERE SchoolId = @s AND ApplicationId = @id;", ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@id", SqlDbType.UniqueIdentifier, id));
        await Audit(c, t, a, schoolId, scope.Org, "admissions.application.enrolled", "admissions.Application", id, new { student, enrollment, createdProfile = created }, ct);
        await t.CommitAsync(ct);
        return new { applicationId = id, studentId = student, enrollmentId = enrollment, createdProfile = created, status = "enrolled", guardian = guardianResult };
    }

    // =========================================================================
    // 3. Visitor Log (سجل زوار المدرسة والاستقبال)
    // =========================================================================

    public async Task<object> GetVisitors(
        AccountSession a,
        Guid school,
        DateOnly? date,
        Guid? hostEmployeeId,
        string? cursor = null,
        int offset = 0,
        int limit = 50,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        offset = Math.Max(0, offset);
        limit = Math.Clamp(limit, 1, 100);
        var page = Keyset.Parse($"admissions.visitors|{schoolId}|{date:yyyy-MM-dd}|{hostEmployeeId}", cursor, offset, limit,
            new KeyColumn("vl.ArrivedAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("vl.VisitorLogId", SqlDbType.UniqueIdentifier, true));
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "visitors.read", ct);

        var where = "WHERE vl.SchoolId = @s ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@lim", SqlDbType.Int, page.Fetch),
            ("@off", SqlDbType.Int, offset)
        };

        if (date.HasValue)
        {
            where += "AND CAST(vl.ArrivedAtUtc AS date) = @dt ";
            ps.Add(("@dt", SqlDbType.Date, date.Value.ToDateTime(TimeOnly.MinValue)));
        }

        if (hostEmployeeId.HasValue)
        {
            where += "AND vl.HostEmployeeId = @host ";
            ps.Add(("@host", SqlDbType.UniqueIdentifier, hostEmployeeId.Value));
        }

        var sql =
            "SELECT vl.VisitorLogId AS id, vl.VisitorName AS visitorName, vl.Purpose AS purpose, " +
            "vl.HostEmployeeId AS hostEmployeeId, CONCAT(p.GivenName, N' ', p.FamilyName) AS hostEmployeeName, " +
            "vl.ArrivedAtUtc AS arrivedAt, vl.DepartedAtUtc AS departedAt, " +
            "CONCAT(recP.GivenName, N' ', recP.FamilyName) AS recordedByName" + page.Select + " " +
            "FROM operations.VisitorLog vl " +
            "JOIN people.EmployeeProfile emp ON emp.SchoolId = vl.SchoolId AND emp.EmployeeId = vl.HostEmployeeId " +
            "JOIN people.Person p ON p.PersonId = emp.PersonId " +
            "JOIN security.UserAccount u ON u.UserId = vl.RecordedByUserId " +
            "JOIN people.Person recP ON recP.PersonId = u.PersonId " +
            where + page.Where +
            page.OrderBy +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            (page.HasCursor ? "" : "SELECT COUNT(*) AS total FROM operations.VisitorLog vl " + where + ";");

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
                ["visitorName"] = r.GetString(1),
                ["purpose"] = r.GetString(2),
                ["hostEmployeeId"] = r.GetGuid(3),
                ["hostEmployeeName"] = r.GetString(4),
                ["arrivedAt"] = r.GetDateTime(5),
                ["departedAt"] = r.IsDBNull(6) ? null : r.GetDateTime(6),
                ["recordedByName"] = r.GetString(7),
                ["__k0"] = r.GetDateTime(8),
                ["__k1"] = r.GetGuid(9)
            });
        }

        int? total = null;
        if (!page.HasCursor && await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        var (pageRecords, nextCursor) = page.Page(records);
        return new { records = pageRecords, total, offset, limit, nextCursor };
    }

    public async Task<object> LogVisitorArrival(AccountSession a, Guid school, VisitorArrivalInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.VisitorName, 200, "اسم الزائر");
        Text(x.Purpose, 1000, "سبب الزيارة");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "visitors.manage", ct);

        // Verify host employee exists and is active
        var hostRows = await QueryRows(
            c, t,
            "SELECT 1 FROM people.EmployeeProfile WHERE SchoolId = @s AND EmployeeId = @host AND EmploymentStatus = 'active';",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@host", SqlDbType.UniqueIdentifier, x.HostEmployeeId));

        if (hostRows.Count == 0)
            throw new OperationProblem(404, "الموظف المضيف غير موجود أو غير نشط في هذه المدرسة.");

        var logId = Guid.NewGuid();
        var arrivedAt = x.ArrivedAtUtc ?? DateTime.UtcNow;

        await ExecCommand(
            c, t,
            "INSERT operations.VisitorLog (VisitorLogId, SchoolId, VisitorName, Purpose, HostEmployeeId, ArrivedAtUtc, RecordedByUserId) " +
            "VALUES (@id, @s, @name, @purp, @host, @arr, @u);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, logId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@name", SqlDbType.NVarChar, x.VisitorName.Trim()),
            ("@purp", SqlDbType.NVarChar, x.Purpose.Trim()),
            ("@host", SqlDbType.UniqueIdentifier, x.HostEmployeeId),
            ("@arr", SqlDbType.DateTime2, arrivedAt),
            ("@u", SqlDbType.UniqueIdentifier, a.Id));

        await Audit(c, t, a, schoolId, scope.Org, "visitor.arrived", "operations.VisitorLog", logId, new { x.VisitorName, x.HostEmployeeId }, ct);
        await t.CommitAsync(ct);

        return new { id = logId, visitorName = x.VisitorName, arrivedAt };
    }

    public async Task<object> LogVisitorDeparture(AccountSession a, Guid school, Guid visitorLogId, VisitorDepartureInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "visitors.manage", ct);

        var logRows = await QueryRows(
            c, t,
            "SELECT VisitorLogId, ArrivedAtUtc, DepartedAtUtc FROM operations.VisitorLog WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND VisitorLogId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, visitorLogId));

        if (logRows.Count == 0)
            throw new OperationProblem(404, "سجل الزيارة غير موجود.");

        var arrivedAt = (DateTime)logRows[0]["ArrivedAtUtc"]!;
        var departedAt = x.DepartedAtUtc ?? DateTime.UtcNow;

        if (departedAt < arrivedAt)
            throw new OperationProblem(400, "وقت المغادرة لا يمكن أن يسبق وقت الوصول.");

        await ExecCommand(
            c, t,
            "UPDATE operations.VisitorLog SET DepartedAtUtc = @dep WHERE SchoolId = @s AND VisitorLogId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, visitorLogId),
            ("@dep", SqlDbType.DateTime2, departedAt));

        await Audit(c, t, a, schoolId, scope.Org, "visitor.departed", "operations.VisitorLog", visitorLogId, new { departedAt }, ct);
        await t.CommitAsync(ct);

        return new { id = visitorLogId, departedAt };
    }
}
