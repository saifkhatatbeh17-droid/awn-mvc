using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Planning;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PlanContent([Required, StringLength(5000)] string Objectives, [Required, StringLength(10000)] string Activities, [Required, StringLength(5000)] string Assessment, [StringLength(3000)] string? Resources, DateOnly? LessonDate, [MaxLength(10)] List<Guid>? FileIds, LessonPreparation? Preparation = null, TermPreparation? TermPreparation = null);
public sealed record LessonStage([StringLength(2000)] string Teacher, [StringLength(2000)] string Learner, [Range(0, 300)] int Minutes);
public sealed record LessonPreparation([StringLength(200)] string Unit, [StringLength(2000)] string PriorLearning, [Range(1, 30)] int LessonCount, [StringLength(200)] string Section, [Range(0, 100)] int StudentCount, [StringLength(3000)] string Reflection, [StringLength(200)] string TeacherName, [MinLength(4), MaxLength(4)] List<LessonStage> Stages, [StringLength(100)] string? PeriodOrder = null);
public sealed record TermPlanRow([StringLength(30)] string Unit, [StringLength(3000)] string Outcomes, [StringLength(3000)] string Resources, [StringLength(3000)] string Teaching, [StringLength(3000)] string Strategies, [StringLength(3000)] string Tools, [StringLength(3000)] string Activities, [StringLength(3000)] string Reflection);
public sealed record TermPreparation([StringLength(200)] string Level, [StringLength(200)] string Semester, [Range(1, 300)] int LessonCount, [Range(1, 500)] int PeriodCount, DateOnly? From, DateOnly? To, [StringLength(3000)] string PriorKnowledge, [StringLength(200)] string TeacherName, [Required, MinLength(1), MaxLength(10)] List<TermPlanRow> Rows);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PlanInput(Guid AssignmentId, [Required] string PlanType, [Required, StringLength(200)] string Title, [Required] PlanContent Content, string? Revision, [Required, StringLength(500)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PlanDecision([Required] string Action, [Required] string Revision, [Required, StringLength(3000)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ProgressInput(int CompletedUnits, int TotalUnits, string? Revision, [Required, StringLength(1000)] string Note);
public sealed class PlanningService(SqlAccountStore accounts)
{
    private static async Task<Dictionary<string, object?>> Find(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, Guid id, DateOnly today, CancellationToken ct)
    {
        var own = a.Role == "teacher" ? " AND EXISTS(SELECT 1 FROM people.EmployeeProfile em JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE em.EmployeeId=ta.EmployeeId AND u.UserId=@u)" : "";
        if (a.Role == "supervisor")
            own = " AND security.CanSupervise(@u,@s,ta.EmployeeId,ta.SubjectId,@today)=1";
        await using var cmd = Command(c, t, "SELECT p.PlanId AS id,p.TeachingAssignmentId AS assignmentId,p.PlanType AS planType,p.Title AS title,p.Status AS status,p.CurrentVersionNo AS version,p.RowVersion AS revision,v.PlanVersionId AS versionId,v.PayloadJson AS content,v.CreatedByUserId AS authorId,ta.EmployeeId AS employeeId,(SELECT Name FROM academic.Subject WHERE SubjectId=ta.SubjectId) AS subjectName,(SELECT Name FROM academic.ClassSection WHERE ClassSectionId=ta.ClassSectionId) AS className,(SELECT CONCAT(pe.GivenName,N' ',pe.FamilyName) FROM people.EmployeeProfile em JOIN people.Person pe ON pe.PersonId=em.PersonId WHERE em.EmployeeId=ta.EmployeeId) AS teacherName FROM learning.[Plan] p " + (t is not null ? "WITH(UPDLOCK,HOLDLOCK) " : "") + "JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=p.TeachingAssignmentId JOIN learning.PlanVersion v ON v.PlanId=p.PlanId AND v.VersionNo=p.CurrentVersionNo WHERE p.SchoolId=@s AND p.PlanId=@id" + own + ";", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@today", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue)));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        if (!await r.ReadAsync(ct))
            throw new OperationProblem(404, "الخطة غير متاحة لهذا الحساب.");
        return Row(r);
    }
    private static async Task<(Guid Employee, DateOnly Start, DateOnly End)> Assignment(SqlConnection c, SqlTransaction t, AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        await using var cmd = Command(c, t, "SELECT ta.EmployeeId,term.StartDate,term.EndDate FROM academic.TeachingAssignment ta JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId WHERE ta.SchoolId=@s AND ta.TeachingAssignmentId=@id AND ta.Status='active' AND em.EmploymentStatus IN('active','on_leave') AND term.Status IN('active','planned') AND y.Status IN('active','planned') AND(@admin=1 OR EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@u AND u.PersonId=em.PersonId));", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@admin", SqlDbType.Bit, a.Role is "principal" or "admin"));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        if (!await r.ReadAsync(ct))
            throw new OperationProblem(404, "الإسناد غير متاح لإنشاء أو تحرير الخطة.");
        return (r.GetGuid(0), DateOnly.FromDateTime(r.GetDateTime(1)), DateOnly.FromDateTime(r.GetDateTime(2)));
    }
    public async Task<object> ListAsync(AccountSession a, Guid? requested, string? type, int offset, int limit, CancellationToken ct)
    {
        Paging(offset, limit);
        if (a.Role is not ("teacher" or "supervisor" or "principal" or "admin"))
            throw new OperationProblem(403, "لا تملك صلاحية الخطط.");
        if (type is not null && type is not ("daily" or "term"))
            throw new OperationProblem(400, "نوع الخطة غير صالح.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "plans.read", ct);
        var own = a.Role == "teacher" ? " AND EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@u AND u.PersonId=em.PersonId)" : " AND p.Status<>'draft'";
        if (a.Role == "supervisor")
            own += " AND security.CanSupervise(@u,@s,ta.EmployeeId,ta.SubjectId,@today)=1";
        var sql = "FROM learning.[Plan] p JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=p.TeachingAssignmentId JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN people.Person pe ON pe.PersonId=em.PersonId WHERE p.SchoolId=@s AND(@type IS NULL OR p.PlanType=@type)" + (a.Role is "principal" or "admin" ? "" : own);
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@type", SqlDbType.VarChar, type), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Command(c, null, "SELECT COUNT(*) " + sql, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        var records = new List<object>();
        await using (var cmd = Command(c, null, "SELECT p.PlanId AS id,p.Title AS title,p.PlanType AS planType,p.Status AS status,p.CurrentVersionNo AS version,p.RowVersion AS revision,su.Name AS subjectName,cl.Name AS className,CONCAT(pe.GivenName,N' ',pe.FamilyName) AS teacherName " + sql + " ORDER BY p.CreatedAtUtc DESC,p.PlanId OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                records.Add(Row(r));
        return new
        {
            records,
            total,
            offset,
            limit,
            canManage = await SqlPermissionGate.AllowsAsync(c, null, a, "plans.manage", ct),
            canReview = await SqlPermissionGate.AllowsAsync(c, null, a, "plans.review", ct)
        };
    }
    public async Task<object> GetAsync(AccountSession a, Guid? requested, Guid id, CancellationToken ct)
    {
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "plans.read", ct);
        var row = await Find(c, null, a, school, id, scope.Today, ct);
        if (a.Role is not ("teacher" or "principal" or "admin") && (string)row["status"]! == "draft")
            throw new OperationProblem(404, "الخطة غير متاحة.");
        var versions = new List<object>();
        await using (var cmd = Command(c, null, "SELECT VersionNo AS version,PayloadJson AS content,CreatedAtUtc AS createdAt FROM learning.PlanVersion WHERE SchoolId=@s AND PlanId=@id ORDER BY VersionNo DESC;", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id)))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                versions.Add(Row(r));
        var reviews = new List<object>();
        await using (var cmd = Command(c, null, "SELECT v.VersionNo AS version,r.Decision AS decision,r.Comments AS comments,r.ReviewedAtUtc AS reviewedAt,CONCAT(pe.GivenName,N' ',pe.FamilyName) AS reviewerName,JSON_VALUE(ae.MetadataJson,'$.reviewerRole') AS reviewerRole FROM learning.PlanReview r JOIN learning.PlanVersion v ON v.PlanVersionId=r.PlanVersionId JOIN security.UserAccount ua ON ua.UserId=r.ReviewerUserId LEFT JOIN people.Person pe ON pe.PersonId=ua.PersonId OUTER APPLY(SELECT TOP(1) MetadataJson FROM audit.AuditEvent WHERE SchoolId=r.SchoolId AND EntityType='learning.Plan' AND EntityId=CONVERT(nvarchar(100),v.PlanId) AND JSON_VALUE(MetadataJson,'$.reviewId')=CONVERT(nvarchar(36),r.PlanReviewId) ORDER BY AuditEventId DESC) ae WHERE r.SchoolId=@s AND v.PlanId=@id ORDER BY r.ReviewedAtUtc,r.PlanReviewId;", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id)))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                reviews.Add(Row(r));
        object? progress = null;
        await using (var cmd = Command(c, null, "SELECT CompletedUnits AS completedUnits,TotalUnits AS totalUnits,Note AS note,RowVersion AS revision FROM learning.PlanProgress WHERE SchoolId=@s AND PlanId=@id;", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id)))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            if (await r.ReadAsync(ct))
                progress = Row(r);
        row["content"] = JsonSerializer.Deserialize<JsonElement>((string)row["content"]!);
        return new
        {
            plan = row,
            versions,
            reviews,
            progress
        };
    }
    public async Task<object> SaveAsync(AccountSession a, Guid? requested, Guid? id, PlanInput x, CancellationToken ct)
    {
        Text(x.Title, 200, "عنوان الخطة");
        Text(x.Note, 500, "سبب التعديل");
        if (x.PlanType is not ("daily" or "term") || x.Content is null)
            throw new OperationProblem(400, "بيانات الخطة غير صالحة.");
        Text(x.Content.Objectives, 5000, "الأهداف");
        Text(x.Content.Activities, 10000, "الأنشطة");
        Text(x.Content.Assessment, 5000, "التقييم");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "plans.manage", ct);
        if (a.Role is not ("teacher" or "principal" or "admin"))
            throw new OperationProblem(403, "تحرير الخطة غير مسموح لهذا الدور.");
        var assignment = await Assignment(c, t, a, school, x.AssignmentId, ct);
        if (x.PlanType == "daily" && (x.Content.LessonDate is not DateOnly date || date < assignment.Start || date > assignment.End) || x.PlanType == "term" && x.Content.LessonDate is not null)
            throw new OperationProblem(400, "تاريخ الخطة اليومية يجب أن يقع ضمن الفصل، والخطة الفصلية لا تتطلب تاريخ يوم.");
        if (x.Content.TermPreparation is { } termPlan)
        {
            if (x.PlanType != "term" || termPlan.From is DateOnly from && (from < assignment.Start || from > assignment.End) || termPlan.To is DateOnly to && (to < assignment.Start || to > assignment.End) || termPlan.From > termPlan.To)
                throw new OperationProblem(400, "الفترة الزمنية للخطة الفصلية يجب أن تكون مرتبة وضمن الفصل الدراسي.");
        }
        if (x.PlanType == "term" && x.Content.Preparation is not null)
            throw new OperationProblem(400, "استخدم نموذج الخطة الفصلية لهذا النوع.");
        foreach (var file in (x.Content.FileIds ?? []).Distinct())
            await FileOwner(c, t, a, school, file, ct);
        if ((x.Content.FileIds?.Count ?? 0) > 10 || x.Content.FileIds?.Distinct().Count() != x.Content.FileIds?.Count)
            throw new OperationProblem(400, "مرفقات الخطة غير صالحة.");
        Dictionary<string, object?>? old = null;
        var version = 1;
        if (id is not null)
        {
            old = await Find(c, t, a, school, id.Value, scope.Today, ct);
            Revision((string)old["revision"]!, x.Revision);
            if ((string)old["status"]! is not ("draft" or "returned"))
                throw new OperationProblem(409, "الخطة قيد المراجعة أو معتمدة؛ لا يمكن تعديلها.");
            if ((Guid)old["assignmentId"]! != x.AssignmentId || (string)old["planType"]! != x.PlanType)
                throw new OperationProblem(400, "لا يمكن تغيير هوية الإسناد أو نوع الخطة بعد إنشائها.");
            using var previousPayload = JsonDocument.Parse((string)old["content"]!);
            if (x.Content.Preparation is null && previousPayload.RootElement.TryGetProperty("preparation", out var originalPreparation) && originalPreparation.ValueKind == JsonValueKind.Object)
                throw new OperationProblem(400, "يجب الاحتفاظ بنموذج التحضير في النسخة المعدلة.");
            if (x.Content.TermPreparation is null && previousPayload.RootElement.TryGetProperty("termPreparation", out var originalTermPreparation) && originalTermPreparation.ValueKind == JsonValueKind.Object)
                throw new OperationProblem(400, "يجب الاحتفاظ بنموذج الخطة الفصلية في النسخة المعدلة.");
            version = (int)old["version"]! + 1;
        }
        var target = id ?? Guid.NewGuid();
        var json = JsonSerializer.Serialize(x.Content, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
        await using (var cmd = Command(c, t, id is null ? "INSERT learning.[Plan](PlanId,SchoolId,TeachingAssignmentId,PlanType,Title,CurrentVersionNo) VALUES(@id,@s,@a,@type,@title,@version);" : "UPDATE learning.[Plan] SET Title=@title,CurrentVersionNo=@version,Status='draft' WHERE PlanId=@id;", ("@id", SqlDbType.UniqueIdentifier, target), ("@s", SqlDbType.UniqueIdentifier, school), ("@a", SqlDbType.UniqueIdentifier, x.AssignmentId), ("@type", SqlDbType.VarChar, x.PlanType), ("@title", SqlDbType.NVarChar, x.Title.Trim()), ("@version", SqlDbType.Int, version)))
            await cmd.ExecuteNonQueryAsync(ct);
        await using (var cmd = Command(c, t, "INSERT learning.PlanVersion(SchoolId,PlanId,VersionNo,PayloadJson,ContentHash,CreatedByUserId) VALUES(@s,@id,@v,@json,@hash,@u);", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, target), ("@v", SqlDbType.Int, version), ("@json", SqlDbType.NVarChar, json), ("@hash", SqlDbType.Binary, SHA256.HashData(Encoding.UTF8.GetBytes(json))), ("@u", SqlDbType.UniqueIdentifier, a.Id)))
            await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, id is null ? "plans.create" : "plans.version", "learning.Plan", target, new
        {
            note = x.Note,
            version,
            before = old
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id = target,
            version
        };
    }
    internal static async Task FileOwner(SqlConnection c, SqlTransaction t, AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        await using var cmd = Command(c, t, "SELECT COUNT(*) FROM core.FileObject WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND FileObjectId=@id AND UploadedByUserId=@u AND Status='active';", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@u", SqlDbType.UniqueIdentifier, a.Id));
        if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) != 1)
            throw new OperationProblem(404, "المرفق غير متاح لهذا الحساب.");
    }
    public async Task<object> DecideAsync(AccountSession a, Guid? requested, Guid id, PlanDecision x, CancellationToken ct)
    {
        Text(x.Note, 3000, "ملاحظات الإجراء");
        var review = x.Action is "approved" or "returned";
        if (!review && x.Action is not ("submit" or "archive"))
            throw new OperationProblem(400, "إجراء الخطة غير صالح.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, review ? "plans.review" : "plans.manage", ct);
        var old = await Find(c, t, a, school, id, scope.Today, ct);
        Revision((string)old["revision"]!, x.Revision);
        var status = (string)old["status"]!;
        using var payload = JsonDocument.Parse((string)old["content"]!);
        var dual = ((string)old["planType"]! == "daily" && payload.RootElement.TryGetProperty("preparation", out var preparation) && preparation.ValueKind == JsonValueKind.Object) || ((string)old["planType"]! == "term" && payload.RootElement.TryGetProperty("termPreparation", out var termPreparation) && termPreparation.ValueKind == JsonValueKind.Object);
        Guid? reviewId = null;
        const string approvals = " FROM audit.AuditEvent WHERE SchoolId=@s AND EntityType='learning.Plan' AND EntityId=CONVERT(nvarchar(100),@id) AND ActionCode='plans.approved' AND JSON_VALUE(MetadataJson,'$.version')=CONVERT(nvarchar(20),@version) AND JSON_VALUE(MetadataJson,'$.reviewerRole') IN('principal','supervisor')";
        if (dual && review)
        {
            if (a.Role is not ("principal" or "supervisor")) throw new OperationProblem(403, "يتطلب هذا النموذج اعتماد المدير والمشرف التربوي.");
            await using var prior = Command(c, t, "SELECT COUNT(*)" + approvals + " AND(JSON_VALUE(MetadataJson,'$.reviewerRole')=@role OR ActorUserId=@u);", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@version", SqlDbType.Int, old["version"]), ("@role", SqlDbType.VarChar, a.Role), ("@u", SqlDbType.UniqueIdentifier, a.Id));
            if (x.Action == "approved" && Convert.ToInt32(await prior.ExecuteScalarAsync(ct)) > 0) throw new OperationProblem(409, "سُجّل اعتمادك بالفعل؛ تنتظر الخطة اعتماد الطرف الآخر.");
        }
        if (dual && x.Action == "submit" && status == "returned") throw new OperationProblem(409, "احفظ نسخة معدّلة قبل إعادة الإرسال للاعتماد.");
        if (review)
        {
            if (a.Role is not ("principal" or "supervisor" or "admin") || status != "submitted" || (Guid)old["authorId"]! == a.Id)
                throw new OperationProblem(409, "لا يمكن اعتماد هذه الخطة أو مراجعة عملك بنفسك.");
            await using var cmd = Command(c, t, "INSERT learning.PlanReview(SchoolId,PlanVersionId,ReviewerUserId,Decision,Comments) OUTPUT INSERTED.PlanReviewId VALUES(@s,@v,@u,@decision,@note);", ("@s", SqlDbType.UniqueIdentifier, school), ("@v", SqlDbType.UniqueIdentifier, old["versionId"]), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@decision", SqlDbType.VarChar, x.Action), ("@note", SqlDbType.NVarChar, x.Note.Trim()));
            reviewId = (Guid)(await cmd.ExecuteScalarAsync(ct))!;
        }
        else
        {
            if (a.Role is not ("teacher" or "principal" or "admin"))
                throw new OperationProblem(403, "لا تملك صلاحية الإجراء.");
            await Assignment(c, t, a, school, (Guid)old["assignmentId"]!, ct);
            if (x.Action == "submit" && status is not ("draft" or "returned") || x.Action == "archive" && status is not ("draft" or "returned" or "approved"))
                throw new OperationProblem(409, "حالة الخطة لا تسمح بالإجراء.");
        }
        var next = x.Action == "submit" ? "submitted" : x.Action == "archive" ? "archived" : x.Action;
        await Audit(c, t, a, school, scope.Org, "plans." + x.Action, "learning.Plan", id, new
        {
            note = x.Note, previous = status, version = old["version"], reviewerRole = review ? a.Role : null, reviewId
        }, ct);
        if (dual && x.Action == "approved")
        {
            await using var count = Command(c, t, "SELECT CASE WHEN COUNT(DISTINCT JSON_VALUE(MetadataJson,'$.reviewerRole'))=2 AND COUNT(DISTINCT ActorUserId)>=2 THEN 1 ELSE 0 END" + approvals, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@version", SqlDbType.Int, old["version"]));
            next = Convert.ToInt32(await count.ExecuteScalarAsync(ct)) == 1 ? "approved" : "submitted";
        }
        await using (var cmd = Command(c, t, "UPDATE learning.[Plan] SET Status=@status WHERE PlanId=@id;", ("@status", SqlDbType.VarChar, next), ("@id", SqlDbType.UniqueIdentifier, id)))
            await cmd.ExecuteNonQueryAsync(ct);
        await t.CommitAsync(ct);
        return new
        {
            id,
            status = next
        };
    }
    public async Task<object> ProgressAsync(AccountSession a, Guid? requested, Guid id, ProgressInput x, CancellationToken ct)
    {
        Text(x.Note, 1000, "ملاحظة الإنجاز");
        if (x.TotalUnits is < 1 or > 10000 || x.CompletedUnits < 0 || x.CompletedUnits > x.TotalUnits)
            throw new OperationProblem(400, "أعداد وحدات المنهج غير صالحة.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "plans.manage", ct);
        var plan = await Find(c, t, a, school, id, scope.Today, ct);
        if ((string)plan["status"]! != "approved")
            throw new OperationProblem(409, "يسجل تقدم التنفيذ للخطة المعتمدة فقط.");
        await Assignment(c, t, a, school, (Guid)plan["assignmentId"]!, ct);
        string? revision = null;
        await using (var cmd = Command(c, t, "SELECT RowVersion FROM learning.PlanProgress WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND PlanId=@id;", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id)))
            if (await cmd.ExecuteScalarAsync(ct) is byte[] bytes)
                revision = Convert.ToBase64String(bytes);
        if (revision is null && x.Revision is not null || revision is not null && revision != x.Revision)
            throw new OperationProblem(409, "تغير سجل تقدم التنفيذ؛ حدّث البيانات.");
        await using (var cmd = Command(c, t, revision is null ? "INSERT learning.PlanProgress(SchoolId,PlanId,CompletedUnits,TotalUnits,Note,RecordedByUserId) VALUES(@s,@id,@done,@total,@note,@u);" : "UPDATE learning.PlanProgress SET CompletedUnits=@done,TotalUnits=@total,Note=@note,RecordedByUserId=@u,RecordedAtUtc=SYSUTCDATETIME() WHERE SchoolId=@s AND PlanId=@id;", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@done", SqlDbType.Int, x.CompletedUnits), ("@total", SqlDbType.Int, x.TotalUnits), ("@note", SqlDbType.NVarChar, x.Note.Trim()), ("@u", SqlDbType.UniqueIdentifier, a.Id)))
            await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, "plans.progress", "learning.Plan", id, new
        {
            x.CompletedUnits,
            x.TotalUnits,
            x.Note
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
}
