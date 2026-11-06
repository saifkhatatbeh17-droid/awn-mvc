using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using Microsoft.Data.SqlClient;
namespace awn_mvc.SchoolLinks;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record GuardianLinkInput([Required] Guid? StudentId, [Required] Guid? GuardianId,
 [Required, StringLength(40)] string RelationshipCode, [Required] bool? IsPrimaryContact, [Required] bool? CanViewAttendance,
 [Required] bool? CanViewGrades, [Required] bool? CanViewFinance, [Required] DateOnly? ValidFrom, DateOnly? ValidTo,
 [Required] string Status, string? Revision, [Required, StringLength(500)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record TeachingInput([Required] Guid? EmployeeId, [Required] Guid? YearId, [Required] Guid? TermId,
 [Required] Guid? ClassId, [Required] Guid? SubjectId, [Required] string Status, string? Revision, [Required, StringLength(500)] string Note, [Range(1, 50)] int? WeeklyPeriods = null);
public sealed class LinkProblem(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}

public sealed class SchoolLinksService(SqlAccountStore accounts)
{
    private static bool Global(AccountSession a) => a.OrganizationId is null && a.SchoolId is null && a.SqlRole is "admin" or "platform_owner";
    private static SqlCommand Cmd(SqlConnection c, SqlTransaction? t, string sql, params (string, SqlDbType, object?)[] parameters)
    {
        var cmd = new SqlCommand(sql, c, t);
        foreach (var (k, type, v) in parameters)
            cmd.Parameters.Add(k, type).Value = v ?? DBNull.Value;
        return cmd;
    }
    private static Dictionary<string, object?> Row(SqlDataReader r)
    {
        var row = new Dictionary<string, object?>();
        for (var i = 0; i < r.FieldCount; i++)
            row[r.GetName(i)] = r.IsDBNull(i) ? null : r.GetValue(i) switch
            {
                byte[] b => Convert.ToBase64String(b),
                DateTime d => DateOnly.FromDateTime(d),
                var v => v
            };
        return row;
    }
    private static string Snapshot(Dictionary<string, object?> row) => Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new[] { "id", "studentId", "guardianId", "relationshipCode", "isPrimaryContact", "canViewAttendance", "canViewGrades", "canViewFinance", "validFrom", "validTo", "status" }.Select(k => row[k]).ToArray()))));
    private static void CheckRevision(string? revision, string expected)
    {
        if (revision is null || !string.Equals(revision, expected, StringComparison.Ordinal))
            throw new LinkProblem(409, "تغيّرت البيانات. حدّث السجل قبل الحفظ.");
    }
    private static async Task<(Guid Org, DateOnly Today)> Scope(SqlConnection c, SqlTransaction? t, AccountSession actor, Guid school, string kind, bool write, bool self, CancellationToken ct)
    {
        if (!self && !await SqlPermissionGate.AllowsAsync(c, t, actor, (kind == "guardians" ? "family.links" : "teaching") + (write ? ".manage" : ".read"), ct))
            throw new LinkProblem(403, "لا تملك صلاحية إدارة الروابط والإسنادات.");
        if (self && (actor.SchoolId != school || actor.Role is not ("parent" or "teacher")))
            throw new LinkProblem(403, "هذا المسار لحساب المدرسة المرتبط فقط.");
        await using var cmd = Cmd(c, t, "SELECT s.OrganizationId,s.TimeZoneId FROM core.School s JOIN core.Organization o ON o.OrganizationId=s.OrganizationId WHERE s.SchoolId=@school AND s.Status='active' AND o.Status='active' AND (@global=1 OR(s.OrganizationId=@org AND(@own IS NULL OR s.SchoolId=@own)));", ("@school", SqlDbType.UniqueIdentifier, school), ("@global", SqlDbType.Bit, !self && Global(actor)), ("@org", SqlDbType.UniqueIdentifier, actor.OrganizationId), ("@own", SqlDbType.UniqueIdentifier, actor.SchoolId));
        Guid org;
        DateOnly today;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (!await r.ReadAsync(ct))
                throw new LinkProblem(404, "المدرسة غير متاحة.");
            org = r.GetGuid(0);
            try
            {
                today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById(r.GetString(1))));
            }
            catch (TimeZoneNotFoundException) { throw new LinkProblem(503, "تحتاج المنطقة الزمنية للمدرسة إلى ضبط."); }
            catch (InvalidTimeZoneException) { throw new LinkProblem(503, "إعداد المنطقة الزمنية غير صالح."); }
        }
        await using var license = Cmd(c, t, "EXEC core.AssertOrganizationLicense @OrganizationId=@org;", ("@org", SqlDbType.UniqueIdentifier, org));
        await license.ExecuteNonQueryAsync(ct);
        return (org, today);
    }
    private const string GuardianColumns = "x.StudentGuardianId AS id,x.StudentId AS studentId,x.GuardianId AS guardianId,x.RelationshipCode AS relationshipCode,x.IsPrimaryContact AS isPrimaryContact,x.CanViewAttendance AS canViewAttendance,x.CanViewGrades AS canViewGrades,x.CanViewFinance AS canViewFinance,x.ValidFrom AS validFrom,x.ValidTo AS validTo,x.Status AS status";
    private const string TeachingColumns = "x.TeachingAssignmentId AS id,x.EmployeeId AS employeeId,x.SchoolYearId AS yearId,x.TermId AS termId,x.ClassSectionId AS classId,x.SubjectId AS subjectId,x.Status AS status,x.WeeklyPeriods AS weeklyPeriods,x.RowVersion AS revision";
    private static void Kind(string kind)
    {
        if (kind is not ("guardians" or "teaching"))
            throw new LinkProblem(404, "القسم غير معروف.");
    }
    public async Task<object> ListAsync(AccountSession actor, Guid school, string kind, string? search, int offset, int limit, CancellationToken ct)
    {
        Kind(kind);
        if (offset < 0 || limit is < 1 or > 200 || search?.Length > 100)
            throw new LinkProblem(400, "خيارات البحث غير صالحة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, actor, school, kind == "teachers" || kind == "terms" || kind == "subjects" ? "teaching" : kind, false, false, ct);
        var joins = kind == "guardians" ? "FROM people.StudentGuardian x JOIN people.StudentProfile s ON s.StudentId=x.StudentId JOIN people.Person p ON p.PersonId=s.PersonId JOIN people.GuardianProfile gp ON gp.GuardianId=x.GuardianId JOIN people.Person q ON q.PersonId=gp.PersonId" : "FROM academic.TeachingAssignment x JOIN people.EmployeeProfile em ON em.EmployeeId=x.EmployeeId JOIN people.Person p ON p.PersonId=em.PersonId JOIN core.SchoolYear y ON y.SchoolYearId=x.SchoolYearId JOIN core.AcademicTerm t ON t.TermId=x.TermId JOIN academic.Subject su ON su.SubjectId=x.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=x.ClassSectionId";
        var fields = kind == "guardians" ? GuardianColumns + ",s.StudentNumber AS studentNumber,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS studentName,COALESCE(NULLIF(q.PreferredName,N''),CONCAT(q.GivenName,N' ',q.FamilyName)) AS guardianName,CONVERT(bit,CASE WHEN x.Status='active' AND x.ValidFrom<=@today AND(x.ValidTo IS NULL OR x.ValidTo>=@today) THEN 1 ELSE 0 END) AS effective" : TeachingColumns + ",em.EmployeeNumber AS employeeNumber,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS employeeName,y.Name AS yearName,t.Name AS termName,su.Name AS subjectName,cl.Name AS className,em.Specialization AS specialization,(SELECT COUNT(*) FROM academic.TimetableLesson l WHERE l.SchoolId=x.SchoolId AND l.TeachingAssignmentId=x.TeachingAssignmentId AND l.Status='active' AND @today BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,t.EndDate) AND @today BETWEEN t.StartDate AND t.EndDate) AS scheduledPeriods,(SELECT SUM(ta.WeeklyPeriods) FROM academic.TeachingAssignment ta WHERE ta.SchoolId=x.SchoolId AND ta.EmployeeId=x.EmployeeId AND ta.TermId=x.TermId AND ta.Status='active') AS teacherWeeklyPeriods";
        var filter = " WHERE x.SchoolId=@school AND(@q IS NULL OR CHARINDEX(@q,CONCAT(p.GivenName,N' ',p.FamilyName,N' ',p.PreferredName,N' '," + (kind == "guardians" ? "s.StudentNumber,N' ',q.GivenName,N' ',q.FamilyName,N' ',q.PreferredName" : "em.EmployeeNumber,N' ',su.Name,N' ',cl.Name") + "))>0)";
        var ps = new (string, SqlDbType, object?)[] { ("@school", SqlDbType.UniqueIdentifier, school), ("@q", SqlDbType.NVarChar, string.IsNullOrWhiteSpace(search) ? null : search.Trim()), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Cmd(c, null, "SELECT COUNT(*) " + joins + filter, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        await using var cmd = Cmd(c, null, "SELECT " + fields + " " + joins + filter + " ORDER BY id OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps);
        var records = new List<object>();
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        while (await r.ReadAsync(ct))
        {
            var row = Row(r);
            if (kind == "guardians")
                row["revision"] = Snapshot(row);
            records.Add(row);
        }
        return new
        {
            records,
            total,
            offset,
            limit,
            today = scope.Today,
            canManage = await SqlPermissionGate.AllowsAsync(c, null, actor, (kind == "guardians" ? "family.links" : "teaching") + ".manage", ct)
        };
    }
    private const string AccountEligibility = """
 EXISTS(SELECT 1 FROM security.UserAccount u WITH(UPDLOCK,HOLDLOCK) JOIN security.UserRole ur ON ur.UserId=u.UserId JOIN security.Role r ON r.RoleId=ur.RoleId
 JOIN security.SchoolMembership m ON m.UserId=u.UserId AND m.SchoolId=ur.SchoolId AND m.MemberType=r.Code
 WHERE u.PersonId=gp.PersonId AND u.Status='active' AND ur.SchoolId=@school AND r.Code=@role AND ur.Status='active'
 AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())
 AND m.Status='active' AND m.ValidFrom<=@today AND(m.ValidTo IS NULL OR m.ValidTo>=@today))
 """;
    public async Task<object> OptionsAsync(AccountSession actor, Guid school, string kind, Guid? year, Guid? section, string? search, int offset, int limit, CancellationToken ct)
    {
        if (offset < 0 || limit is < 1 or > 200 || search?.Length > 100)
            throw new LinkProblem(400, "خيارات البحث غير صالحة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, actor, school, kind == "teachers" || kind == "terms" || kind == "subjects" ? "teaching" : kind, false, false, ct);
        var (select, from) = kind switch
        {
            "guardians" => ("gp.GuardianId AS id,(SELECT TOP(1) Username FROM security.UserAccount WHERE PersonId=gp.PersonId ORDER BY Username) AS code,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS name", "FROM people.GuardianProfile gp JOIN people.Person p ON p.PersonId=gp.PersonId WHERE " + AccountEligibility + " AND(@q IS NULL OR CHARINDEX(@q,CONCAT(p.GivenName,N' ',p.FamilyName,N' ',p.PreferredName))>0)"),
            "teachers" => ("gp.EmployeeId AS id,gp.EmployeeNumber AS code,gp.Specialization AS specialization,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS name", "FROM people.EmployeeProfile gp JOIN people.Person p ON p.PersonId=gp.PersonId WHERE gp.SchoolId=@school AND gp.EmploymentStatus='active' AND " + AccountEligibility + " AND(@q IS NULL OR CHARINDEX(@q,CONCAT(gp.EmployeeNumber,N' ',p.GivenName,N' ',p.FamilyName,N' ',p.PreferredName))>0)"),
            "terms" when year is not null => ("gp.TermId AS id,gp.Code AS code,gp.Name AS name,gp.StartDate AS startDate,gp.EndDate AS endDate", "FROM core.AcademicTerm gp WHERE gp.SchoolId=@school AND gp.SchoolYearId=@year AND gp.Status IN('active','planned')"),
            "subjects" when section is not null => ("gp.SubjectId AS id,gp.Code AS code,gp.Name AS name", "FROM academic.Subject gp JOIN academic.ClassSection cl ON cl.ClassSectionId=@class AND cl.SchoolId=gp.SchoolId JOIN academic.GradeLevel g ON g.GradeLevelId=cl.GradeLevelId WHERE gp.SchoolId=@school AND gp.Status='active' AND(gp.StageId IS NULL OR gp.StageId=g.StageId)"),
            _ => throw new LinkProblem(400, "نوع المرجع غير صالح أو يحتاج السنة والشعبة.")
        };
        var ps = new (string, SqlDbType, object?)[] { ("@school", SqlDbType.UniqueIdentifier, school), ("@year", SqlDbType.UniqueIdentifier, year), ("@class", SqlDbType.UniqueIdentifier, section), ("@role", SqlDbType.VarChar, kind == "teachers" ? "teacher" : "parent"), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@q", SqlDbType.NVarChar, string.IsNullOrWhiteSpace(search) ? null : search.Trim()), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Cmd(c, null, "SELECT COUNT(*) " + from, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        await using var cmd = Cmd(c, null, "SELECT " + select + " " + from + " ORDER BY name,id OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps);
        var records = new List<object>();
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
            records.Add(Row(r));
        return new
        {
            records,
            total,
            offset,
            limit
        };
    }
    private static async Task<Dictionary<string, object?>> Find(SqlConnection c, SqlTransaction t, Guid school, string kind, Guid id, string? revision, CancellationToken ct)
    {
        var table = kind == "guardians" ? "people.StudentGuardian" : "academic.TeachingAssignment";
        var key = kind == "guardians" ? "StudentGuardianId" : "TeachingAssignmentId";
        await using var cmd = Cmd(c, t, "SELECT " + (kind == "guardians" ? GuardianColumns : TeachingColumns) + $" FROM {table} x WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND {key}=@id;", ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        if (!await r.ReadAsync(ct))
            throw new LinkProblem(404, "السجل غير موجود في المدرسة.");
        var row = Row(r);
        CheckRevision(revision, kind == "guardians" ? Snapshot(row) : (string)row["revision"]!);
        return row;
    }
    private static async Task Audit(SqlConnection c, SqlTransaction t, AccountSession actor, Guid school, Guid org, string kind, Guid id, string action, object metadata, CancellationToken ct)
    {
        await using var cmd = Cmd(c, t, "INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@org,@school,@actor,@action,@entity,@id,'success',@metadata);", ("@org", SqlDbType.UniqueIdentifier, org), ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@action", SqlDbType.VarChar, "links." + kind + "." + action), ("@entity", SqlDbType.VarChar, kind == "guardians" ? "people.StudentGuardian" : "academic.TeachingAssignment"), ("@id", SqlDbType.NVarChar, id.ToString()), ("@metadata", SqlDbType.NVarChar, JsonSerializer.Serialize(metadata)));
        await cmd.ExecuteNonQueryAsync(ct);
    }
    public async Task<Guid> SaveGuardianAsync(AccountSession actor, Guid school, Guid? id, GuardianLinkInput x, CancellationToken ct)
    {
        if (x.StudentId is null || x.GuardianId is null || x.ValidFrom is null || x.IsPrimaryContact is null || x.CanViewAttendance is null || x.CanViewGrades is null || x.CanViewFinance is null || string.IsNullOrWhiteSpace(x.RelationshipCode) || string.IsNullOrWhiteSpace(x.Note) || x.ValidTo < x.ValidFrom || !new[] { "active", "revoked", "expired" }.Contains(x.Status) || id is null && x.Status != "active" || x.Status != "active" && x.ValidTo is null)
            throw new LinkProblem(400, "تحقق من العلاقة والفترة والصلاحيات والسبب؛ إغلاق الرابط يحتاج تاريخ نهاية.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, actor, school, "guardians", true, false, ct);
        var old = id is Guid key ? await Find(c, t, school, "guardians", key, x.Revision, ct) : null;
        if (old is not null && ((Guid)old["studentId"]! != x.StudentId || (Guid)old["guardianId"]! != x.GuardianId || (string)old["status"]! != "active"))
            throw new LinkProblem(409, "الرابط المغلق للقراءة فقط، ولا يمكن استبدال الطالب أو ولي الأمر.");
        if (x.Status == "expired" && x.ValidTo > scope.Today)
            throw new LinkProblem(400, "الرابط المنتهي يحتاج نهاية لا تتجاوز تاريخ المدرسة الحالي.");
        await using (var student = Cmd(c, t, "SELECT PersonId,Status FROM people.StudentProfile WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND StudentId=@id;", ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, x.StudentId)))
        {
            await using var r = await student.ExecuteReaderAsync(ct);
            if (!await r.ReadAsync(ct))
                throw new LinkProblem(400, "الطالب لا ينتمي إلى المدرسة.");
            if (x.Status == "active" && r.GetString(1) == "archived")
                throw new LinkProblem(409, "ملف الطالب مؤرشف.");
        }
        if (x.Status == "active")
        {
            await using var eligible = Cmd(c, t, "SELECT COUNT(*) FROM people.GuardianProfile gp WITH(UPDLOCK,HOLDLOCK) WHERE gp.GuardianId=@guardian AND " + AccountEligibility + " AND gp.PersonId<>(SELECT PersonId FROM people.StudentProfile WHERE StudentId=@student);", ("@guardian", SqlDbType.UniqueIdentifier, x.GuardianId), ("@student", SqlDbType.UniqueIdentifier, x.StudentId), ("@school", SqlDbType.UniqueIdentifier, school), ("@role", SqlDbType.VarChar, "parent"), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)));
            if (Convert.ToInt32(await eligible.ExecuteScalarAsync(ct)) != 1)
                throw new LinkProblem(400, "ولي الأمر يحتاج حسابًا ودورًا وعضوية فعالة في المدرسة، ولا يمكن ربط الشخص بنفسه.");
        }
        var target = id ?? Guid.NewGuid();
        if (x.Status == "active")
        {
            await using var duplicate = Cmd(c, t, "SELECT COUNT(*) FROM people.StudentGuardian WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND StudentId=@student AND StudentGuardianId<>@id AND Status='active' AND ValidFrom<=COALESCE(@end,'99991231') AND COALESCE(ValidTo,'99991231')>=@start AND(GuardianId=@guardian OR(@primary=1 AND IsPrimaryContact=1));", ("@school", SqlDbType.UniqueIdentifier, school), ("@student", SqlDbType.UniqueIdentifier, x.StudentId), ("@id", SqlDbType.UniqueIdentifier, target), ("@start", SqlDbType.Date, x.ValidFrom.Value.ToDateTime(TimeOnly.MinValue)), ("@end", SqlDbType.Date, x.ValidTo?.ToDateTime(TimeOnly.MinValue)), ("@guardian", SqlDbType.UniqueIdentifier, x.GuardianId), ("@primary", SqlDbType.Bit, x.IsPrimaryContact));
            if (Convert.ToInt32(await duplicate.ExecuteScalarAsync(ct)) > 0)
                throw new LinkProblem(409, "توجد علاقة متداخلة لولي الأمر نفسه، أو جهة اتصال أساسية أخرى في الفترة المحددة.");
        }
        var sql = id is null ? "INSERT people.StudentGuardian(StudentGuardianId,SchoolId,StudentId,GuardianId,RelationshipCode,IsPrimaryContact,CanViewAttendance,CanViewGrades,CanViewFinance,ValidFrom,ValidTo,Status) VALUES(@id,@school,@student,@guardian,@relation,@primary,@attendance,@grades,@finance,@start,@end,@status);" : "UPDATE people.StudentGuardian SET RelationshipCode=@relation,IsPrimaryContact=@primary,CanViewAttendance=@attendance,CanViewGrades=@grades,CanViewFinance=@finance,ValidFrom=@start,ValidTo=@end,Status=@status WHERE SchoolId=@school AND StudentGuardianId=@id;";
        await using (var save = Cmd(c, t, sql, ("@id", SqlDbType.UniqueIdentifier, target), ("@school", SqlDbType.UniqueIdentifier, school), ("@student", SqlDbType.UniqueIdentifier, x.StudentId), ("@guardian", SqlDbType.UniqueIdentifier, x.GuardianId), ("@relation", SqlDbType.NVarChar, x.RelationshipCode.Trim()), ("@primary", SqlDbType.Bit, x.IsPrimaryContact), ("@attendance", SqlDbType.Bit, x.CanViewAttendance), ("@grades", SqlDbType.Bit, x.CanViewGrades), ("@finance", SqlDbType.Bit, x.CanViewFinance), ("@start", SqlDbType.Date, x.ValidFrom.Value.ToDateTime(TimeOnly.MinValue)), ("@end", SqlDbType.Date, x.ValidTo?.ToDateTime(TimeOnly.MinValue)), ("@status", SqlDbType.VarChar, x.Status)))
            await save.ExecuteNonQueryAsync(ct);
        await Audit(c, t, actor, school, scope.Org, "guardians", target, id is null ? "create" : x.Status == "active" ? "update" : x.Status, new
        {
            note = x.Note.Trim(),
            before = old,
            permissions = new
            {
                x.CanViewAttendance,
                x.CanViewGrades,
                x.CanViewFinance,
                x.IsPrimaryContact
            }
        }, ct);
        await t.CommitAsync(ct);
        return target;
    }
    public async Task<Guid> SaveTeachingAsync(AccountSession actor, Guid school, Guid? id, TeachingInput x, CancellationToken ct)
    {
        if (x.WeeklyPeriods is < 1 or > 50 || actor.Role == "principal" && x.WeeklyPeriods is null)
            throw new LinkProblem(400, "حدد عدد الحصص الأسبوعية للشعبة بين 1 و50.");
        if (x.EmployeeId is null || x.YearId is null || x.TermId is null || x.ClassId is null || x.SubjectId is null || string.IsNullOrWhiteSpace(x.Note) || !new[] { "active", "inactive", "ended" }.Contains(x.Status) || id is null && x.Status != "active")
            throw new LinkProblem(400, "اختر المعلم والسنة والفصل والشعبة والمبحث، وأدخل سبب الإجراء.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, actor, school, "teaching", true, false, ct);
        var old = id is Guid key ? await Find(c, t, school, "teaching", key, x.Revision, ct) : null;
        if (old is not null && (new[] { ("employeeId", x.EmployeeId), ("yearId", x.YearId), ("termId", x.TermId), ("classId", x.ClassId), ("subjectId", x.SubjectId) }.Any(pair => (Guid)old[pair.Item1]! != pair.Item2)))
            throw new LinkProblem(409, "مراجع الإسناد ثابتة لحفظ التاريخ. غيّر الحالة أو أنشئ إسنادًا مستقلًا.");
        if (old is not null && x.Status != (string)old["status"]! && x.Status != "active")
        {
            await using var pending = Cmd(c, t, "SELECT (SELECT COUNT(*) FROM academic.TimetableLesson WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND TeachingAssignmentId=@id AND Status='active')+(SELECT COUNT(*) FROM learning.Assignment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND TeachingAssignmentId=@id AND Status='published')+(SELECT COUNT(*) FROM assessment.Gradebook WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND TeachingAssignmentId=@id AND Status NOT IN('published','locked','archived'));", ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
            if (Convert.ToInt32(await pending.ExecuteScalarAsync(ct)) > 0)
                throw new LinkProblem(409, "أغلق الحصص والواجبات المنشورة ودفاتر العلامات غير النهائية قبل إيقاف الإسناد.");
        }
        if (x.Status == "active")
        {
            await using (var employee = Cmd(c, t, "SELECT COUNT(*) FROM people.EmployeeProfile gp WITH(UPDLOCK,HOLDLOCK) WHERE gp.SchoolId=@school AND gp.EmployeeId=@id AND gp.EmploymentStatus='active' AND " + AccountEligibility, ("@id", SqlDbType.UniqueIdentifier, x.EmployeeId), ("@school", SqlDbType.UniqueIdentifier, school), ("@role", SqlDbType.VarChar, "teacher"), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue))))
            if (Convert.ToInt32(await employee.ExecuteScalarAsync(ct)) != 1)
                throw new LinkProblem(400, "اختر موظفًا نشطًا مرتبطًا بحساب معلم وعضوية فعالة في المدرسة.");
            await using var reference = Cmd(c, t, """
    SELECT COUNT(*) FROM core.SchoolYear y WITH(UPDLOCK,HOLDLOCK) JOIN core.AcademicTerm t WITH(UPDLOCK,HOLDLOCK) ON t.SchoolYearId=y.SchoolYearId AND t.SchoolId=y.SchoolId
    JOIN academic.ClassSection cl WITH(UPDLOCK,HOLDLOCK) ON cl.SchoolYearId=y.SchoolYearId AND cl.SchoolId=y.SchoolId
    JOIN academic.GradeLevel g WITH(UPDLOCK,HOLDLOCK) ON g.GradeLevelId=cl.GradeLevelId
    JOIN academic.Stage st WITH(UPDLOCK,HOLDLOCK) ON st.StageId=g.StageId
    JOIN academic.Subject su WITH(UPDLOCK,HOLDLOCK) ON su.SchoolId=y.SchoolId AND(su.StageId IS NULL OR su.StageId=g.StageId)
    WHERE y.SchoolId=@school AND y.SchoolYearId=@year AND t.TermId=@term AND cl.ClassSectionId=@class AND su.SubjectId=@subject
    AND y.Status IN('active','planned') AND t.Status IN('active','planned') AND cl.Status='active' AND g.Status='active' AND st.Status='active' AND su.Status='active';
    """, ("@school", SqlDbType.UniqueIdentifier, school), ("@year", SqlDbType.UniqueIdentifier, x.YearId), ("@term", SqlDbType.UniqueIdentifier, x.TermId), ("@class", SqlDbType.UniqueIdentifier, x.ClassId), ("@subject", SqlDbType.UniqueIdentifier, x.SubjectId));
            if (Convert.ToInt32(await reference.ExecuteScalarAsync(ct)) != 1)
                throw new LinkProblem(400, "تحقق من توافق المدرسة والسنة والفصل والشعبة ومرحلة المبحث وحالتها.");
        }
        var target = id ?? Guid.NewGuid();
        if (x.Status == "active" && x.WeeklyPeriods is int weekly)
        {
            var workloadError=await awn_mvc.Timetables.WorkloadRules.Check(c,t,school,x.EmployeeId!.Value,x.TermId!.Value,x.SubjectId!.Value,x.ClassId!.Value,target,weekly,ct);
            if(workloadError is not null)throw new LinkProblem(409,workloadError);
            await using var scheduled = Cmd(c,t,"SELECT COALESCE(MAX(n.total),0) FROM (SELECT CASE WHEN @today<t.StartDate THEN t.StartDate ELSE @today END AS d FROM core.AcademicTerm t WHERE t.TermId=@term AND t.SchoolId=@school UNION SELECT l.EffectiveFrom FROM academic.TimetableLesson l WITH(UPDLOCK,HOLDLOCK) WHERE l.SchoolId=@school AND l.TeachingAssignmentId=@id AND l.Status='active' AND l.EffectiveFrom>=@today) dates CROSS APPLY(SELECT COUNT(*) total FROM academic.TimetableLesson l WITH(UPDLOCK,HOLDLOCK) JOIN core.AcademicTerm t ON t.TermId=l.TermId WHERE l.SchoolId=@school AND l.TeachingAssignmentId=@id AND l.Status='active' AND dates.d BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,t.EndDate) AND dates.d<=t.EndDate) n;",("@school",SqlDbType.UniqueIdentifier,school),("@term",SqlDbType.UniqueIdentifier,x.TermId),("@id",SqlDbType.UniqueIdentifier,target),("@today",SqlDbType.Date,scope.Today.ToDateTime(TimeOnly.MinValue)));
            if (weekly < Convert.ToInt32(await scheduled.ExecuteScalarAsync(ct)))
                throw new LinkProblem(409,"النصاب أقل من الحصص المثبتة في الجدول. راجع الحصص القائمة قبل تخفيض العدد.");
        }
        await using (var duplicate = Cmd(c, t, "SELECT COUNT(*) FROM academic.TeachingAssignment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND SchoolYearId=@year AND TermId=@term AND EmployeeId=@employee AND SubjectId=@subject AND ClassSectionId=@class AND TeachingAssignmentId<>@id;", ("@school", SqlDbType.UniqueIdentifier, school), ("@year", SqlDbType.UniqueIdentifier, x.YearId), ("@term", SqlDbType.UniqueIdentifier, x.TermId), ("@employee", SqlDbType.UniqueIdentifier, x.EmployeeId), ("@subject", SqlDbType.UniqueIdentifier, x.SubjectId), ("@class", SqlDbType.UniqueIdentifier, x.ClassId), ("@id", SqlDbType.UniqueIdentifier, target)))
        if (Convert.ToInt32(await duplicate.ExecuteScalarAsync(ct)) > 0)
            throw new LinkProblem(409, "الإسناد موجود بالفعل؛ حدّث حالته بدل تكراره.");
        var sql = id is null ? "INSERT academic.TeachingAssignment(TeachingAssignmentId,SchoolId,SchoolYearId,TermId,EmployeeId,SubjectId,ClassSectionId,Status,WeeklyPeriods) VALUES(@id,@school,@year,@term,@employee,@subject,@class,@status,@weekly);" : "UPDATE academic.TeachingAssignment SET Status=@status,WeeklyPeriods=COALESCE(@weekly,WeeklyPeriods) WHERE SchoolId=@school AND TeachingAssignmentId=@id;";
        await using (var save = Cmd(c, t, sql, ("@id", SqlDbType.UniqueIdentifier, target), ("@school", SqlDbType.UniqueIdentifier, school), ("@year", SqlDbType.UniqueIdentifier, x.YearId), ("@term", SqlDbType.UniqueIdentifier, x.TermId), ("@employee", SqlDbType.UniqueIdentifier, x.EmployeeId), ("@subject", SqlDbType.UniqueIdentifier, x.SubjectId), ("@class", SqlDbType.UniqueIdentifier, x.ClassId), ("@status", SqlDbType.VarChar, x.Status), ("@weekly", SqlDbType.Int, x.WeeklyPeriods)))
            await save.ExecuteNonQueryAsync(ct);
        await Audit(c, t, actor, school, scope.Org, "teaching", target, id is null ? "create" : "update", new
        {
            note = x.Note.Trim(),
            previousStatus = old?["status"],
            status = x.Status
        }, ct);
        await t.CommitAsync(ct);
        return target;
    }
    public async Task<object> MineAsync(AccountSession actor, string? area, Guid? student, int offset, int limit, CancellationToken ct)
    {
        if (actor.SchoolId is not Guid school || actor.Role is not ("parent" or "teacher"))
            throw new LinkProblem(403, "هذا المسار لولي الأمر أو المعلم المرتبط بالمدرسة.");
        if (offset < 0 || limit is < 1 or > 200 || area is not null && !new[] { "attendance", "grades", "finance" }.Contains(area))
            throw new LinkProblem(400, "خيارات المتابعة غير صالحة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, actor, school, "", false, true, ct);
        var allowAttendance = actor.Role == "parent" && await SqlPermissionGate.AllowsAsync(c, null, actor, "attendance.read", ct);
        var allowGrades = actor.Role == "parent" && await SqlPermissionGate.AllowsAsync(c, null, actor, "grades.read", ct);
        var allowFinance = actor.Role == "parent" && await SqlPermissionGate.AllowsAsync(c, null, actor, "finance.read", ct);
        if (area is not null && !(area == "attendance" ? allowAttendance : area == "grades" ? allowGrades : allowFinance))
            throw new LinkProblem(403, "صلاحية الحساب لا تسمح بهذا النوع من المتابعة.");
        if (actor.Role == "teacher" && !await SqlPermissionGate.AllowsAsync(c, null, actor, "students.read", ct))
            throw new LinkProblem(403, "لا تملك صلاحية عرض الإسنادات.");
        var member = " EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=@actor AND m.SchoolId=@school AND m.MemberType=@role AND m.Status='active' AND m.ValidFrom<=@today AND(m.ValidTo IS NULL OR m.ValidTo>=@today)) ";
        var permission = area switch
        {
            "attendance" => " AND x.CanViewAttendance=1",
            "grades" => " AND x.CanViewGrades=1",
            "finance" => " AND x.CanViewFinance=1",
            _ => ""
        };
        var select = actor.Role == "parent" ? "s.StudentId AS id,s.StudentNumber AS code,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS name,x.RelationshipCode AS relationshipCode,CONVERT(bit,CASE WHEN @allowAttendance=1 THEN x.CanViewAttendance ELSE 0 END) AS canViewAttendance,CONVERT(bit,CASE WHEN @allowGrades=1 THEN x.CanViewGrades ELSE 0 END) AS canViewGrades,CONVERT(bit,CASE WHEN @allowFinance=1 THEN x.CanViewFinance ELSE 0 END) AS canViewFinance" : "x.TeachingAssignmentId AS id,su.Code AS code,CONCAT(su.Name,N' / ',cl.Name) AS name,y.Name AS yearName,t.Name AS termName";
        var from = actor.Role == "parent" ? "FROM people.StudentGuardian x JOIN people.GuardianProfile gp ON gp.GuardianId=x.GuardianId JOIN security.UserAccount u ON u.PersonId=gp.PersonId JOIN people.StudentProfile s ON s.StudentId=x.StudentId JOIN people.Person p ON p.PersonId=s.PersonId WHERE x.SchoolId=@school AND u.UserId=@actor AND x.Status='active' AND x.ValidFrom<=@today AND(x.ValidTo IS NULL OR x.ValidTo>=@today) AND(@student IS NULL OR s.StudentId=@student)" + permission :
         "FROM academic.TeachingAssignment x JOIN people.EmployeeProfile em ON em.EmployeeId=x.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId JOIN academic.Subject su ON su.SubjectId=x.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=x.ClassSectionId JOIN core.SchoolYear y ON y.SchoolYearId=x.SchoolYearId JOIN core.AcademicTerm t ON t.TermId=x.TermId WHERE x.SchoolId=@school AND u.UserId=@actor AND x.Status='active' AND em.EmploymentStatus IN('active','on_leave') AND y.Status IN('active','planned') AND t.Status IN('active','planned')";
        from += " AND u.Status='active' AND" + member;
        var ps = new (string, SqlDbType, object?)[] { ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@role", SqlDbType.VarChar, actor.Role), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@student", SqlDbType.UniqueIdentifier, student), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit), ("@allowAttendance", SqlDbType.Bit, allowAttendance), ("@allowGrades", SqlDbType.Bit, allowGrades), ("@allowFinance", SqlDbType.Bit, allowFinance) };
        await using var count = Cmd(c, null, "SELECT COUNT(*) " + from, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        if (student is not null && total == 0)
            throw new LinkProblem(404, "لا توجد صلاحية متابعة فعالة لهذا الطالب في هذا المسار.");
        await using var cmd = Cmd(c, null, "SELECT " + select + " " + from + " ORDER BY name,id OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps);
        var records = new List<object>();
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
            records.Add(Row(r));
        return new
        {
            records,
            total,
            offset,
            limit,
            today = scope.Today
        };
    }
}
