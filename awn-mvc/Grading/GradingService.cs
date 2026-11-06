using System.Data;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using Microsoft.AspNetCore.DataProtection;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Grading;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PolicyComponent(string Code, string Name, decimal? MaximumScore, decimal? Weight, bool Required, string? RegistrySlot = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PolicyInput(Guid Id, Guid YearId, Guid TermId, Guid StageId, Guid? GradeId, Guid? SubjectId, string Code, string Title, string Mode, string Rounding, decimal? TotalMaximum, List<string> Levels, List<PolicyComponent> Components, string? Revision);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PolicyDecision(string Action, string Revision, string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record BookInput(Guid Id, Guid TeachingAssignmentId, Guid PolicyId);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record BookDecision(string Action, int Revision, string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record GradeCell(Guid EnrollmentId, Guid ComponentId, decimal? Score, string? Level, string? Feedback);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record GradeSet(int Revision, List<GradeCell> Cells);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record GradeImport(int Revision, Guid ComponentId, string Type, Guid SourceId, bool ReplaceExisting);

public sealed partial class GradingService(SqlAccountStore accounts, IDataProtectionProvider protection)
{
    private readonly IDataProtector tokens = protection.CreateProtector("Awn.Certificate.028");
    private static async Task<List<Dictionary<string, object?>>> Rows(SqlConnection c, SqlTransaction? t, string sql, CancellationToken ct, params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        var list = new List<Dictionary<string, object?>>();
        while (await rd.ReadAsync(ct))
        {
            var row = Row(rd);
            foreach (var k in row.Keys.ToArray())
            if (row[k] is DateTime d)
                row[k] = DateTime.SpecifyKind(d, DateTimeKind.Utc);
            list.Add(row);
        }
        return list;
    }
    private static async Task Exec(SqlConnection c, SqlTransaction t, string sql, CancellationToken ct, params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await cmd.ExecuteNonQueryAsync(ct);
    }
    private static (string, SqlDbType, object?)[] Ps(AccountSession a, Guid school, DateOnly today, Guid? id = null) => [("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@today", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue)), ("@id", SqlDbType.UniqueIdentifier, id)];
    private static string PolicyPermission(AccountSession a) => a.Role switch { "school_admin" => "grading.policies.prepare", "principal" => "grading.policies.approve", _ => throw new OperationProblem(403, "سياسات العلامات لمسؤول إعداد المدرسة والمدير.") };
    private static string BookPermission(AccountSession a) => a.Role switch { "teacher" => "grades.enter", "supervisor" => "grades.review", "principal" => "grades.publish", _ => throw new OperationProblem(403, "سجل العلامات غير متاح لهذا الدور.") };
    private const string Owner = "EXISTS(SELECT 1 FROM people.EmployeeProfile em JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE em.EmployeeId=ta.EmployeeId AND em.SchoolId=ta.SchoolId AND u.UserId=@u)";
    private static string BookAccess(AccountSession a) => a.Role switch { "teacher" => Owner, "supervisor" => "b.Status NOT IN('draft','returned') AND security.CanSupervise(@u,@s,ta.EmployeeId,ta.SubjectId,@today)=1", "principal" => "1=1", _ => "1=0" };
    private const string BookJoin = " FROM assessment.Gradebook b JOIN academic.TeachingAssignment ta ON ta.SchoolId=b.SchoolId AND ta.TeachingAssignmentId=b.TeachingAssignmentId JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN assessment.GradingPolicy p ON p.GradingPolicyId=b.GradingPolicyId ";
    private const string BookCols = "b.GradebookId AS id,b.TeachingAssignmentId AS teachingAssignmentId,b.GradingPolicyId AS policyId,b.Status AS status,b.Revision AS revision,b.CreatedByUserId AS createdBy,p.Title AS policyTitle,p.VersionNo AS policyVersion,p.Status AS policyStatus,p.AssessmentMode AS mode,p.TotalMaximum AS totalMaximum,p.RoundingRule AS rounding,su.Name AS subjectName,cl.Name AS className";
    private const string PolicyCols = "GradingPolicyId AS id,SchoolYearId AS yearId,TermId AS termId,StageId AS stageId,GradeLevelId AS gradeId,SubjectId AS subjectId,Code AS code,Title AS title,VersionNo AS version,AssessmentMode AS mode,RoundingRule AS rounding,TotalMaximum AS totalMaximum,Status AS status,ReviewStatus AS reviewStatus,RowVersion AS revision,CreatedByUserId AS createdBy,EffectiveFrom AS effectiveFrom,EffectiveTo AS effectiveTo";
    private static async Task Lock(SqlConnection c, SqlTransaction t, Guid school, string key, CancellationToken ct) => await Exec(c, t, "DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=@key,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;IF @r<0 THROW 52810,'Grading record busy.',1;", ct, ("@key", SqlDbType.NVarChar, "Awn.Grading:" + school + ":" + key));
    private static async Task<Dictionary<string, object?>> Policy(SqlConnection c, SqlTransaction? t, Guid school, Guid id, CancellationToken ct)
    {
        var rows = await Rows(c, t, "SELECT " + PolicyCols + " FROM assessment.GradingPolicy WHERE SchoolId=@s AND GradingPolicyId=@id;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        return rows.Count == 1 ? rows[0] : throw new OperationProblem(404, "السياسة غير متاحة.");
    }
    private static async Task<Dictionary<string, object?>> Book(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, Guid id, DateOnly today, CancellationToken ct)
    {
        var rows = await Rows(c, t, "SELECT " + BookCols + BookJoin + " WHERE b.SchoolId=@s AND b.GradebookId=@id AND " + BookAccess(a), ct, Ps(a, school, today, id));
        return rows.Count == 1 ? rows[0] : throw new OperationProblem(404, "سجل العلامات غير متاح.");
    }
    private static async Task<List<Dictionary<string, object?>>> Components(SqlConnection c, SqlTransaction? t, Guid school, Guid policy, CancellationToken ct) => await Rows(c, t, "SELECT GradingComponentId AS id,Code AS code,Name AS name,MaximumScore AS maximumScore,WeightPercent AS weight,IsRequired AS required,RegistrySlot AS registrySlot FROM assessment.GradingComponent WHERE SchoolId=@s AND GradingPolicyId=@id ORDER BY SortOrder,Code;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, policy));
    public async Task<object> Options(AccountSession a, Guid school, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, a.Role == "teacher" ? BookPermission(a) : PolicyPermission(a), ct);
        if (a.Role == "teacher")
        {
            var assignments = await Rows(c, null, "SELECT ta.TeachingAssignmentId AS id,CONCAT(su.Name,N' / ',cl.Name,N' / ',term.Name) AS name FROM academic.TeachingAssignment ta JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId WHERE ta.SchoolId=@s AND ta.Status='active' AND term.Status IN('planned','active') AND y.Status IN('planned','active') AND " + Owner + " ORDER BY name,ta.TeachingAssignmentId;", ct, Ps(a, school, scope.Today));
            var policies = await Rows(c, null, "SELECT p.GradingPolicyId AS id,p.Title AS title,p.VersionNo AS version,ta.TeachingAssignmentId AS assignmentId,CASE WHEN p.AssessmentMode='weighted' AND (SELECT COUNT(*) FROM assessment.GradingComponent co WHERE co.SchoolId=p.SchoolId AND co.GradingPolicyId=p.GradingPolicyId)=4 AND (SELECT COUNT(*) FROM assessment.GradingComponent co WHERE co.SchoolId=p.SchoolId AND co.GradingPolicyId=p.GradingPolicyId AND co.RegistrySlot IS NOT NULL AND co.MaximumScore IS NOT NULL)=4 THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END AS isSheet FROM assessment.GradingPolicy p JOIN academic.TeachingAssignment ta ON ta.SchoolId=p.SchoolId AND ta.SchoolYearId=p.SchoolYearId AND ta.TermId=p.TermId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN academic.GradeLevel g ON g.GradeLevelId=cl.GradeLevelId WHERE p.SchoolId=@s AND p.Status='approved' AND p.StageId=g.StageId AND(p.GradeLevelId IS NULL OR p.GradeLevelId=cl.GradeLevelId) AND(p.SubjectId IS NULL OR p.SubjectId=ta.SubjectId) AND " + Owner + " ORDER BY p.Title,p.VersionNo;", ct, Ps(a, school, scope.Today));
            return new
            {
                assignments,
                policies
            };
        }
        var options = new Dictionary<string, object>();
        foreach (var kind in new[] { "years", "terms", "stages", "grades", "subjects" })
        {
            var (table, cols) = kind switch
            {
                "years" => ("core.SchoolYear", "SchoolYearId AS id,Name AS name,StartDate AS startDate,EndDate AS endDate"),
                "terms" => ("core.AcademicTerm", "TermId AS id,SchoolYearId AS yearId,Name AS name,StartDate AS startDate,EndDate AS endDate"),
                "stages" => ("academic.Stage", "StageId AS id,Name AS name"),
                "grades" => ("academic.GradeLevel", "GradeLevelId AS id,StageId AS stageId,Name AS name"),
                _ => ("academic.Subject", "SubjectId AS id,StageId AS stageId,Name AS name")
            };
            options[kind] = await Rows(c, null, $"SELECT TOP(1000) {cols} FROM {table} WHERE SchoolId=@s AND Status IN('active','planned') ORDER BY Name;", ct, ("@s", SqlDbType.UniqueIdentifier, school));
        }
        return options;
    }
    public async Task<object> Policies(AccountSession a, Guid school, int offset, int limit, CancellationToken ct)
    {
        School(a, school);
        Paging(offset, limit);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, school, PolicyPermission(a), ct);
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@off", SqlDbType.Int, offset), ("@lim", SqlDbType.Int, limit) };
        var count = await Rows(c, null, "SELECT COUNT(*) AS n FROM assessment.GradingPolicy WHERE SchoolId=@s;", ct, ps);
        return new
        {
            records = await Rows(c, null, "SELECT " + PolicyCols + " FROM assessment.GradingPolicy WHERE SchoolId=@s ORDER BY CreatedAtUtc DESC,GradingPolicyId OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;", ct, ps),
            total = count[0]["n"],
            offset,
            limit
        };
    }
    public async Task<object> GetPolicy(AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, school, PolicyPermission(a), ct);
        return new
        {
            item = await Policy(c, null, school, id, ct),
            components = await Components(c, null, school, id, ct),
            levels = await Rows(c, null, "SELECT Name AS name FROM assessment.GradingLevel WHERE SchoolId=@s AND GradingPolicyId=@id ORDER BY SortOrder;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id)),
            history = await Rows(c, null, "SELECT TOP(100) Decision AS decision,Note AS note,CreatedAtUtc AS at FROM assessment.PolicyReview WHERE SchoolId=@s AND GradingPolicyId=@id ORDER BY CreatedAtUtc DESC,PolicyReviewId;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id))
        };
    }
    private static void Validate(PolicyInput x)
    {
        Text(x.Title, 200, "اسم السياسة");
        Text(x.Code, 50, "رمز السياسة");
        if (x.Id == Guid.Empty || !Regex.IsMatch(x.Code, "^[A-Za-z0-9_-]+$") || x.Mode is not ("weighted" or "descriptive" or "hybrid") || x.Rounding is not ("none" or "nearest" or "floor" or "ceiling") || x.Components is null || x.Components.Count is < 1 or > 20 || x.Components.Any(v => v is null) || x.Levels is null)
            throw new OperationProblem(400, "تحقق من نوع السياسة ومكوناتها ورمزها.");
        foreach (var v in x.Components)
        {
            if(v.RegistrySlot is not (null or "" or "month1" or "month2" or "participation" or "final_exam") || !string.IsNullOrEmpty(v.RegistrySlot) && v.MaximumScore is null)
                throw new OperationProblem(400,"اختر تصنيفًا رقميًا صالحًا لكشف مربي الصف.");
            Text(v.Code, 50, "رمز المكون");
            Text(v.Name, 160, "اسم المكون");
            if (!Regex.IsMatch(v.Code, "^[A-Za-z0-9_-]+$") || v.MaximumScore is not null && (v.MaximumScore <= 0 || v.MaximumScore > 10000 || decimal.Round(v.MaximumScore.Value, 4) != v.MaximumScore || v.Weight is null || v.Weight <= 0 || v.Weight > 100 || decimal.Round(v.Weight.Value, 4) != v.Weight) || v.MaximumScore is null && v.Weight is not null)
                throw new OperationProblem(400, "تحقق من الحد الأعلى والوزن لكل مكون رقمي؛ المهارة الوصفية دون وزن.");
        }
        if(x.Components.Where(v=>!string.IsNullOrEmpty(v.RegistrySlot)).Select(v=>v.RegistrySlot).Distinct().Count()!=x.Components.Count(v=>!string.IsNullOrEmpty(v.RegistrySlot)))
            throw new OperationProblem(400,"لا يمكن تكرار تصنيف الشهر أو المشاركة أو النهائي داخل السياسة.");
        if (x.Components.Select(v => v.Code.ToUpperInvariant()).Distinct().Count() != x.Components.Count || x.Components.Select(v => v.Name.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Count() != x.Components.Count)
            throw new OperationProblem(400, "رموز المكونات وأسماؤها يجب أن تكون مختلفة.");
        if (x.Mode == "weighted" && x.Components.Any(v => v.MaximumScore is null) || x.Mode == "descriptive" && x.Components.Any(v => v.MaximumScore is not null) || x.Mode == "hybrid" && (!x.Components.Any(v => v.MaximumScore is null) || !x.Components.Any(v => v.MaximumScore is not null)))
            throw new OperationProblem(400, "المكونات لا تطابق نوع السياسة.");
        if (x.Mode != "descriptive" && (x.TotalMaximum is null || x.TotalMaximum <= 0 || x.TotalMaximum > 10000 || decimal.Round(x.TotalMaximum.Value, 4) != x.TotalMaximum || x.Components.Where(v => v.MaximumScore is not null).Sum(v => v.Weight ?? 0) != 100) || x.Mode == "descriptive" && x.TotalMaximum is not null)
            throw new OperationProblem(400, "مجموع الأوزان الرقمية يجب أن يساوي 100% مع علامة نهائية موجبة.");
        if (x.Mode == "weighted" && x.Levels.Count != 0 || x.Mode != "weighted" && (x.Levels.Count is < 2 or > 12 || x.Levels.Any(v => string.IsNullOrWhiteSpace(v) || v.Length > 100) || x.Levels.Select(v => v.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Count() != x.Levels.Count))
            throw new OperationProblem(400, "أدخل بين مستويين و12 مستوى وصفيًا مختلفًا للتقييم الوصفي أو المختلط.");
    }
    public async Task<object> SavePolicy(AccountSession a, Guid school, PolicyInput x, bool update, CancellationToken ct)
    {
        if (a.Role != "school_admin")
            throw new OperationProblem(403, "إعداد السياسة لمسؤول إعداد المدرسة فقط.");
        School(a, school);
        Validate(x);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, PolicyPermission(a), ct);
        await Lock(c, t, school, "policy:" + x.Code.ToUpperInvariant(), ct);
        var term = await Rows(c, t, "SELECT term.StartDate AS startDate,term.EndDate AS endDate FROM core.AcademicTerm term JOIN core.SchoolYear y ON y.SchoolYearId=term.SchoolYearId JOIN academic.Stage s ON s.SchoolId=term.SchoolId AND s.StageId=@stage WHERE term.SchoolId=@s AND term.TermId=@term AND term.SchoolYearId=@year AND y.Status IN('active','planned') AND term.Status IN('active','planned') AND s.Status='active' AND(@grade IS NULL OR EXISTS(SELECT 1 FROM academic.GradeLevel g WHERE g.SchoolId=@s AND g.GradeLevelId=@grade AND g.StageId=@stage AND g.Status='active')) AND(@subject IS NULL OR EXISTS(SELECT 1 FROM academic.Subject su WHERE su.SchoolId=@s AND su.SubjectId=@subject AND(su.StageId IS NULL OR su.StageId=@stage) AND su.Status='active'));", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@term", SqlDbType.UniqueIdentifier, x.TermId), ("@year", SqlDbType.UniqueIdentifier, x.YearId), ("@stage", SqlDbType.UniqueIdentifier, x.StageId), ("@grade", SqlDbType.UniqueIdentifier, x.GradeId), ("@subject", SqlDbType.UniqueIdentifier, x.SubjectId));
        if (term.Count != 1)
            throw new OperationProblem(400, "تحقق من السنة والفصل والمرحلة والصف والمبحث المتوافقة والفعالة.");
        if (update)
        {
            var old = await Policy(c, t, school, x.Id, ct);
            Revision((string)old["revision"]!, x.Revision);
            if ((string)old["status"]! != "draft" || (string)old["reviewStatus"]! is not ("draft" or "returned"))
                throw new OperationProblem(409, "السياسة قيد الاعتماد أو معتمدة؛ أنشئ نسخة جديدة.");
            if ((string)old["code"]! != x.Code)
                throw new OperationProblem(400, "رمز السياسة ثابت؛ يمكن تعديل اسمها ومحتواها في المسودة.");
        }
        var ps = Ps(a, school, scope.Today, x.Id).Concat(new (string, SqlDbType, object?)[] { ("@year", SqlDbType.UniqueIdentifier, x.YearId), ("@term", SqlDbType.UniqueIdentifier, x.TermId), ("@stage", SqlDbType.UniqueIdentifier, x.StageId), ("@grade", SqlDbType.UniqueIdentifier, x.GradeId), ("@subject", SqlDbType.UniqueIdentifier, x.SubjectId), ("@code", SqlDbType.NVarChar, x.Code), ("@title", SqlDbType.NVarChar, x.Title.Trim()), ("@mode", SqlDbType.VarChar, x.Mode), ("@round", SqlDbType.VarChar, x.Rounding), ("@max", SqlDbType.Decimal, x.TotalMaximum), ("@from", SqlDbType.Date, ((DateOnly)term[0]["startDate"]!).ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, ((DateOnly)term[0]["endDate"]!).ToDateTime(TimeOnly.MinValue)) }).ToArray();
        await Exec(c, t, update ? "DELETE assessment.GradingComponent WHERE SchoolId=@s AND GradingPolicyId=@id;DELETE assessment.GradingLevel WHERE SchoolId=@s AND GradingPolicyId=@id;UPDATE assessment.GradingPolicy SET SchoolYearId=@year,TermId=@term,StageId=@stage,GradeLevelId=@grade,SubjectId=@subject,Title=@title,AssessmentMode=@mode,RoundingRule=@round,TotalMaximum=@max,EffectiveFrom=@from,EffectiveTo=@to,ReviewStatus='draft' WHERE SchoolId=@s AND GradingPolicyId=@id;" : "DECLARE @version int=(SELECT COALESCE(MAX(VersionNo),0)+1 FROM assessment.GradingPolicy WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND Code=@code);INSERT assessment.GradingPolicy(GradingPolicyId,SchoolId,SchoolYearId,TermId,StageId,GradeLevelId,SubjectId,Code,Title,VersionNo,AssessmentMode,RoundingRule,TotalMaximum,EffectiveFrom,EffectiveTo,CreatedByUserId)VALUES(@id,@s,@year,@term,@stage,@grade,@subject,@code,@title,@version,@mode,@round,@max,@from,@to,@u);", ct, ps);
        for (int i = 0; i < x.Components.Count; i++)
        {
            var v = x.Components[i];
            await Exec(c, t, "INSERT assessment.GradingComponent(SchoolId,GradingPolicyId,Code,Name,MaximumScore,WeightPercent,IsRequired,SortOrder,RegistrySlot)VALUES(@s,@id,@code2,@name,@max2,@weight,@required,@order,@slot);", ct, ps.Concat(new (string, SqlDbType, object?)[] { ("@code2", SqlDbType.NVarChar, v.Code), ("@name", SqlDbType.NVarChar, v.Name.Trim()), ("@max2", SqlDbType.Decimal, v.MaximumScore), ("@weight", SqlDbType.Decimal, v.Weight), ("@required", SqlDbType.Bit, v.MaximumScore is not null || v.Required), ("@order", SqlDbType.SmallInt, i), ("@slot",SqlDbType.VarChar,string.IsNullOrEmpty(v.RegistrySlot)?null:v.RegistrySlot) }).ToArray());
        }
        for (int i = 0; i < x.Levels.Count; i++)
            await Exec(c, t, "INSERT assessment.GradingLevel(SchoolId,GradingPolicyId,Name,SortOrder)VALUES(@s,@id,@name,@order);", ct, ps.Concat(new (string, SqlDbType, object?)[] { ("@name", SqlDbType.NVarChar, x.Levels[i].Trim()), ("@order", SqlDbType.SmallInt, i) }).ToArray());
        await Audit(c, t, a, school, scope.Org, "grading.policy.saved", "assessment.GradingPolicy", x.Id, new
        {
            components = x.Components.Count,
            mode = x.Mode
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id = x.Id
        };
    }
    public async Task<object> DecidePolicy(AccountSession a, Guid school, Guid id, PolicyDecision x, CancellationToken ct)
    {
        School(a, school);
        Text(x.Note, 2000, "سبب الإجراء");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, PolicyPermission(a), ct);
        await Lock(c, t, school, "policies", ct);
        var p = await Policy(c, t, school, id, ct);
        Revision((string)p["revision"]!, x.Revision);
        var status = (string)p["status"]!;
        var review = (string)p["reviewStatus"]!;
        var next = (a.Role, x.Action, status, review) switch
        {
            ("school_admin", "submit", "draft", "draft" or "returned") => "submitted",
            ("principal", "approve", "draft", "submitted") => "approved",
            ("principal", "return", "draft", "submitted") => "returned",
            ("principal", "retire", "approved", _) => "retired",
            _ => throw new OperationProblem(409, "الإجراء لا يناسب دورك أو حالة السياسة.")
        };
        if (next == "approved")
        {
            if ((Guid)p["createdBy"]! == a.Id)
                throw new OperationProblem(403, "اعتماد السياسة يحتاج مديرًا مستقلًا عن مُعدّها.");
            var overlap = await Rows(c, t, "SELECT GradingPolicyId FROM assessment.GradingPolicy WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND GradingPolicyId<>@id AND Status='approved' AND SchoolYearId=@year AND TermId=@term AND StageId=@stage AND(GradeLevelId IS NULL OR @grade IS NULL OR GradeLevelId=@grade) AND(SubjectId IS NULL OR @subject IS NULL OR SubjectId=@subject);", ct, Ps(a, school, scope.Today, id).Concat(new (string, SqlDbType, object?)[] { ("@year", SqlDbType.UniqueIdentifier, p["yearId"]), ("@term", SqlDbType.UniqueIdentifier, p["termId"]), ("@stage", SqlDbType.UniqueIdentifier, p["stageId"]), ("@grade", SqlDbType.UniqueIdentifier, p["gradeId"]), ("@subject", SqlDbType.UniqueIdentifier, p["subjectId"]) }).ToArray());
            if (overlap.Count > 0)
                throw new OperationProblem(409, "توجد سياسة معتمدة تتقاطع مع النطاق؛ أوقف استخدامها للسجلات الجديدة قبل اعتماد البديل.");
        }
        var ps = Ps(a, school, scope.Today, id).Concat(new (string, SqlDbType, object?)[] { ("@next", SqlDbType.VarChar, next), ("@note", SqlDbType.NVarChar, x.Note.Trim()) }).ToArray();
        await Exec(c, t, "UPDATE assessment.GradingPolicy SET Status=CASE WHEN @next IN('approved','retired') THEN @next ELSE Status END,ReviewStatus=CASE WHEN @next='retired' THEN ReviewStatus ELSE @next END WHERE SchoolId=@s AND GradingPolicyId=@id;INSERT assessment.PolicyReview(SchoolId,GradingPolicyId,Decision,Note,ActorUserId)VALUES(@s,@id,@next,@note,@u);", ct, ps);
        await Audit(c, t, a, school, scope.Org, "grading.policy." + x.Action, "assessment.GradingPolicy", id, new
        {
            note = x.Note
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
}
