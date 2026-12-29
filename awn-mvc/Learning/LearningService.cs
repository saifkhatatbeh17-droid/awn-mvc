using System.Globalization;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Learning;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AssignmentInput(Guid Id, Guid TeachingAssignmentId, string Title, string? Instructions, DateTimeOffset DueAt, decimal MaximumScore, bool? AllowLate, List<Guid> FileIds, string? Revision, string? DueAtLocal = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record LearningDecision(string Action, string Revision);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SubmissionInput(string? Revision, string? Text, List<Guid> FileIds, bool Submit);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ReviewInput(string Revision, string Action, decimal? Score, string? Feedback);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ResourceInput(Guid Id, Guid TeachingAssignmentId, string Title, string? Description, string Type, string? Url, List<Guid> FileIds, string? Revision);

public sealed partial class LearningService(SqlAccountStore accounts)
{
    // These predicates are also used by private-file downloads; metadata access never grants broader file access.
    public const string TeacherAccess = "EXISTS(SELECT 1 FROM people.EmployeeProfile em JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE em.EmployeeId=ta.EmployeeId AND em.SchoolId=ta.SchoolId AND u.UserId=@u)";
    public const string StudentAccess = "EXISTS(SELECT 1 FROM people.StudentEnrollment en JOIN people.StudentProfile st ON st.StudentId=en.StudentId JOIN security.UserAccount u ON u.PersonId=st.PersonId WHERE en.SchoolId=ta.SchoolId AND en.ClassSectionId=ta.ClassSectionId AND en.SchoolYearId=ta.SchoolYearId AND en.Status='active' AND u.UserId=@u AND @today BETWEEN en.StartDate AND COALESCE(en.EndDate,'99991231'))";
    public static string AssignmentAccess(string role) => role switch { "teacher" => TeacherAccess, "student" => "a.Status IN('published','closed','archived') AND (" + StudentAccess + " OR EXISTS(SELECT 1 FROM learning.Submission sx JOIN people.StudentEnrollment ex ON ex.EnrollmentId=sx.EnrollmentId JOIN people.StudentProfile px ON px.StudentId=ex.StudentId JOIN security.UserAccount ux ON ux.PersonId=px.PersonId WHERE sx.SchoolId=a.SchoolId AND sx.AssignmentId=a.AssignmentId AND ux.UserId=@u))", _ => "1=0" };
    public static string ResourceAccess(string role) => role switch { "teacher" => "r.CreatedByUserId=@u AND " + TeacherAccess, "student" => "r.Status='published' AND " + StudentAccess, _ => "1=0" };
    private static string Permission(AccountSession a, bool resources = false) => a.Role switch { "teacher" => resources ? "resources.manage" : "assignments.manage", "student" => resources ? "resources.read" : "assignments.read", _ => throw new OperationProblem(403, "هذا القسم متاح للمعلم والطالب فقط.") };
    private const string AssignmentJoin = " FROM learning.Assignment a JOIN academic.TeachingAssignment ta ON ta.SchoolId=a.SchoolId AND ta.TeachingAssignmentId=a.TeachingAssignmentId JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId ";
    private const string ResourceJoin = " FROM learning.Resource r JOIN academic.TeachingAssignment ta ON ta.SchoolId=r.SchoolId AND ta.TeachingAssignmentId=r.TargetTeachingAssignmentId JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId ";
    private const string AssignmentColumns = "a.AssignmentId AS id,a.TeachingAssignmentId AS teachingAssignmentId,a.Title AS title,a.Instructions AS instructions,a.DueAtUtc AS dueAt,a.DueAtLocal AS dueAtLocal,(SELECT COUNT(*) FROM learning.AssignmentFile af WHERE af.SchoolId=a.SchoolId AND af.AssignmentId=a.AssignmentId) AS fileCount,a.MaximumScore AS maximumScore,a.AllowLate AS allowLate,a.Status AS status,a.RowVersion AS revision,su.Name AS subjectName,cl.Name AS className";
    // The signed-in student's own submission of each assignment; the score stays hidden until the teacher releases it.
    private const string OwnSubmission = """
         OUTER APPLY(SELECT TOP(1) s.Status AS SubmissionStatus,CASE WHEN v.ReleasedAtUtc IS NOT NULL THEN v.Score END AS Score
          FROM learning.Submission s JOIN people.StudentEnrollment oe ON oe.EnrollmentId=s.EnrollmentId JOIN people.StudentProfile op ON op.StudentId=oe.StudentId JOIN security.UserAccount ou ON ou.PersonId=op.PersonId AND ou.UserId=@u
          LEFT JOIN learning.SubmissionRevision rv ON rv.SchoolId=s.SchoolId AND rv.SubmissionId=s.SubmissionId AND rv.RevisionNo=s.CurrentRevisionNo
          LEFT JOIN learning.SubmissionReview v ON v.SchoolId=rv.SchoolId AND v.SubmissionRevisionId=rv.SubmissionRevisionId
          WHERE s.SchoolId=a.SchoolId AND s.AssignmentId=a.AssignmentId ORDER BY s.CurrentRevisionNo DESC,s.SubmissionId) own
         CROSS APPLY(SELECT CAST(CASE WHEN a.Status='published' AND(own.SubmissionStatus IS NULL OR own.SubmissionStatus IN('draft','returned')) AND(a.AllowLate=1 OR a.DueAtUtc>=SYSUTCDATETIME()) THEN 1 ELSE 0 END AS bit) AS Actionable) todo
        """;
    private const string ResourceColumns = "r.ResourceId AS id,r.TargetTeachingAssignmentId AS teachingAssignmentId,r.Title AS title,r.Description AS description,r.ResourceType AS type,r.ExternalUrl AS url,r.Status AS status,r.Revision AS revision,su.Name AS subjectName,cl.Name AS className";
    private static (string, SqlDbType, object?)[] Ps(AccountSession a, Guid s, DateOnly today, Guid? id = null) => [("@s", SqlDbType.UniqueIdentifier, s), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@today", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue)), ("@id", SqlDbType.UniqueIdentifier, id)];
    private static async Task<List<Dictionary<string, object?>>> Rows(SqlConnection c, SqlTransaction? t, string sql, CancellationToken ct, params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await using var r = await cmd.ExecuteReaderAsync(ct);
        var list = new List<Dictionary<string, object?>>();
        while (await r.ReadAsync(ct))
        {
            var row = Row(r);
            foreach (var k in row.Keys.ToArray())
            if (row[k] is DateTime d)
                row[k] = k=="dueAtLocal" ? d.ToString("yyyy-MM-dd'T'HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture) : DateTime.SpecifyKind(d, DateTimeKind.Utc);
            list.Add(row);
        }
        return list;
    }
    private static async Task Exec(SqlConnection c, SqlTransaction t, string sql, CancellationToken ct, params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await cmd.ExecuteNonQueryAsync(ct);
    }
    private static async Task Lock(SqlConnection c, SqlTransaction t, Guid school, Guid id, CancellationToken ct) => await Exec(c, t, "DECLARE @v int;EXEC @v=sys.sp_getapplock @Resource=@key,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;IF @v<0 THROW 52709,'Learning record busy.',1;", ct, ("@key", SqlDbType.NVarChar, "Awn.Learning:" + school + ":" + id));
    private static void Teacher(AccountSession a)
    {
        if (a.Role != "teacher")
            throw new OperationProblem(403, "الإجراء متاح للمعلم فقط.");
    }
    private static void Files(List<Guid>? ids)
    {
        if (ids is null || ids.Count > 10 || ids.Any(id => id == Guid.Empty) || ids.Distinct().Count() != ids.Count)
            throw new OperationProblem(400, "أرفق عشرة ملفات مختلفة كحد أقصى.");
    }
    private static async Task CheckFiles(SqlConnection c, SqlTransaction t, AccountSession a, Guid school, List<Guid> ids, CancellationToken ct)
    {
        foreach (var id in ids)
        {
            var rows = await Rows(c, t, "SELECT FileObjectId FROM core.FileObject WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND FileObjectId=@id AND UploadedByUserId=@u AND Status='active';", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@u", SqlDbType.UniqueIdentifier, a.Id));
            if (rows.Count == 0)
                throw new OperationProblem(404, "أحد المرفقات غير متاح أو لا يخص حسابك.");
        }
    }
    private static async Task<Dictionary<string, object?>> Find(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, Guid id, DateOnly today, CancellationToken ct, bool resource = false)
    {
        var rows = await Rows(c, t, "SELECT " + (resource ? ResourceColumns : AssignmentColumns) + (resource ? ResourceJoin : AssignmentJoin) + " WHERE " + (resource ? "r.SchoolId=@s AND r.ResourceId=@id AND " + ResourceAccess(a.Role) : "a.SchoolId=@s AND a.AssignmentId=@id AND " + AssignmentAccess(a.Role)), ct, Ps(a, school, today, id));
        if (rows.Count == 0)
            throw new OperationProblem(404, resource ? "المصدر غير متاح." : "الواجب غير متاح.");
        return rows[0];
    }
    private static async Task<Dictionary<string, object?>> Teaching(SqlConnection c, SqlTransaction t, AccountSession a, Guid school, Guid id, DateOnly today, CancellationToken ct)
    {
        var rows = await Rows(c, t, "SELECT ta.SubjectId AS subjectId,term.StartDate AS startDate,term.EndDate AS endDate,sc.TimeZoneId AS zone FROM academic.TeachingAssignment ta JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId JOIN core.School sc ON sc.SchoolId=ta.SchoolId WHERE ta.SchoolId=@s AND ta.TeachingAssignmentId=@id AND u.UserId=@u AND em.EmploymentStatus IN('active','on_leave') AND ta.Status='active' AND term.Status IN('active','planned') AND y.Status IN('active','planned');", ct, Ps(a, school, today, id));
        if (rows.Count == 0)
            throw new OperationProblem(404, "إسناد التدريس غير متاح.");
        return rows[0];
    }
    public async Task<object> List(AccountSession a, Guid school, bool resource, int offset, int limit, CancellationToken ct, string? status = null, string? query = null)
    {
        School(a, school);
        Paging(offset, limit);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, Permission(a, resource), ct);
        var own = !resource && a.Role == "student";
        var join = (resource ? ResourceJoin : AssignmentJoin) + (own ? OwnSubmission : "") + " WHERE " + (resource ? "r.SchoolId=@s AND " + ResourceAccess(a.Role) : "a.SchoolId=@s AND " + AssignmentAccess(a.Role));
        if(status is not (null or "" or "draft" or "published" or "closed" or "archived")||query?.Length>200)throw new OperationProblem(400,"تحقق من تصفية الواجبات ونص البحث.");
        if(!resource)join+=" AND(@status IS NULL OR a.Status=@status) AND(@q IS NULL OR a.Title LIKE @q ESCAPE '~')";
        var search=string.IsNullOrWhiteSpace(query)?null:"%"+query.Trim().Replace("~","~~").Replace("%","~%").Replace("_","~_").Replace("[","~[")+"%";
        var ps = Ps(a, school, scope.Today).Concat(new (string, SqlDbType, object?)[] { ("@off", SqlDbType.Int, offset), ("@lim", SqlDbType.Int, limit),("@status",SqlDbType.VarChar,string.IsNullOrEmpty(status)?null:status),("@q",SqlDbType.NVarChar,search) }).ToArray();
        var total = await Rows(c, null, "SELECT COUNT(*) AS total" + join, ct, ps);
        var rows = await Rows(c, null, "SELECT " + (resource ? ResourceColumns : AssignmentColumns) + (own ? ",own.SubmissionStatus AS submissionStatus,own.Score AS score,todo.Actionable AS actionable" : "") + join + " ORDER BY " + (resource ? "r.CreatedAtUtc DESC,r.ResourceId" : (own ? "todo.Actionable DESC,CASE WHEN todo.Actionable=1 THEN a.DueAtUtc END," : "") + "a.DueAtUtc DESC,a.AssignmentId") + " OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;", ct, ps);
        return new
        {
            records = rows,
            total = total[0]["total"],
            timeZone = await Zone(c,school,ct),
            offset,
            limit
        };
    }
    private static async Task<object> Attachments(SqlConnection c, SqlTransaction? t, Guid school, Guid id, string kind, CancellationToken ct)
    {
        var (table, col) = kind switch
        {
            "assignment" => ("learning.AssignmentFile", "AssignmentId"),
            "resource" => ("learning.ResourceFile", "ResourceId"),
            _ => ("learning.SubmissionRevisionFile", "SubmissionRevisionId")
        };
        return await Rows(c, t, $"SELECT f.FileObjectId AS id,f.OriginalName AS name,f.ContentType AS contentType,f.SizeBytes AS size FROM {table} x JOIN core.FileObject f ON f.SchoolId=x.SchoolId AND f.FileObjectId=x.FileObjectId WHERE x.SchoolId=@s AND x.{col}=@id AND f.Status='active' ORDER BY f.OriginalName,f.FileObjectId;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
    }
    public async Task<object> Get(AccountSession a, Guid school, Guid id, bool resource, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, Permission(a, resource), ct);
        var item = await Find(c, null, a, school, id, scope.Today, ct, resource);
        var files = await Attachments(c, null, school, id, resource ? "resource" : "assignment", ct);
        if (resource)
            return new
            {
                item,
                files
            };
        var submissions = await Rows(c, null, "SELECT s.SubmissionId AS id,s.Status AS status,s.CurrentRevisionNo AS currentRevisionNo,s.RowVersion AS revision,CONCAT(p.GivenName,N' ',p.FamilyName) AS studentName FROM learning.Submission s JOIN people.StudentEnrollment en ON en.EnrollmentId=s.EnrollmentId JOIN people.StudentProfile st ON st.StudentId=en.StudentId JOIN people.Person p ON p.PersonId=st.PersonId WHERE s.SchoolId=@s AND s.AssignmentId=@id " + (a.Role == "student" ? "AND EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@u AND u.PersonId=st.PersonId)" : "") + " ORDER BY studentName,s.SubmissionId;", ct, Ps(a, school, scope.Today, id));
        return new
        {
            item,
            files,
            timeZone=await Zone(c,school,ct),
            submissions
        };
    }
    public async Task<object> SaveAssignment(AccountSession a, Guid school, AssignmentInput x, bool update, CancellationToken ct)
    {
        Teacher(a);
        School(a, school);
        Text(x.Title, 200, "عنوان الواجب");
        Files(x.FileIds);
        if (x.Id == Guid.Empty || x.TeachingAssignmentId == Guid.Empty || x.Instructions?.Length > 10000 || x.MaximumScore <= 0 || x.MaximumScore > 10000 || decimal.Round(x.MaximumScore, 4) != x.MaximumScore)
            throw new OperationProblem(400, "تحقق من بيانات الواجب والعلامة القصوى.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, Permission(a), ct);
        await Lock(c, t, school, x.Id, ct);
        var teaching = await Teaching(c, t, a, school, x.TeachingAssignmentId, scope.Today, ct);
        var zone = TimeZoneInfo.FindSystemTimeZoneById((string)teaching["zone"]!);
        var dueAt=x.DueAt;
        if(x.DueAtLocal is not null)
        {
            if(!DateTime.TryParseExact(x.DueAtLocal,"yyyy-MM-ddTHH:mm",CultureInfo.InvariantCulture,DateTimeStyles.None,out var local)||zone.IsInvalidTime(local)||zone.IsAmbiguousTime(local))
                throw new OperationProblem(400,"اختر موعد تسليم صالحًا وواضحًا بتوقيت المدرسة.");
            dueAt=new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(local,DateTimeKind.Unspecified),zone));
        }
        var due = TimeZoneInfo.ConvertTime(dueAt, zone).DateTime;
        var day = DateOnly.FromDateTime(due);
        if (day < (DateOnly)teaching["startDate"]! || day > (DateOnly)teaching["endDate"]!)
            throw new OperationProblem(400, "موعد التسليم يجب أن يقع ضمن الفصل بتوقيت المدرسة.");
        if (update)
        {
            var row = await Find(c, t, a, school, x.Id, scope.Today, ct);
            Revision((string)row["revision"]!, x.Revision);
            if ((string)row["status"]! != "draft")
                throw new OperationProblem(409, "الواجب المنشور مقفل؛ أنشئ واجبًا جديدًا لتغيير محتواه.");
        }
        await CheckFiles(c, t, a, school, x.FileIds, ct);
        var ps = Ps(a, school, scope.Today, x.Id).Concat(new (string, SqlDbType, object?)[] { ("@ta", SqlDbType.UniqueIdentifier, x.TeachingAssignmentId), ("@title", SqlDbType.NVarChar, x.Title.Trim()), ("@text", SqlDbType.NVarChar, x.Instructions), ("@due", SqlDbType.DateTime2, dueAt.UtcDateTime), ("@local", SqlDbType.DateTime2, due), ("@max", SqlDbType.Decimal, x.MaximumScore), ("@late", SqlDbType.Bit, x.AllowLate ?? true) }).ToArray();
        await Exec(c, t, update ? "DELETE learning.AssignmentFile WHERE SchoolId=@s AND AssignmentId=@id;UPDATE learning.Assignment SET TeachingAssignmentId=@ta,Title=@title,Instructions=@text,DueAtLocal=@local,DueAtUtc=@due,MaximumScore=@max,AllowLate=@late WHERE SchoolId=@s AND AssignmentId=@id;" : "INSERT learning.Assignment(AssignmentId,SchoolId,TeachingAssignmentId,Title,Instructions,DueAtLocal,DueAtUtc,MaximumScore,AllowLate,CreatedByUserId,Status)VALUES(@id,@s,@ta,@title,@text,@local,@due,@max,@late,@u,'draft');", ct, ps);
        foreach (var f in x.FileIds)
            await Exec(c, t, "INSERT learning.AssignmentFile(SchoolId,AssignmentId,FileObjectId)VALUES(@s,@id,@f);", ct, ps.Append(("@f", SqlDbType.UniqueIdentifier, (object?)f)).ToArray());
        await Audit(c, t, a, school, scope.Org, "assignment.saved", "learning.Assignment", x.Id, new
        {
            fileCount = x.FileIds.Count
        }, ct);
        var saved=await Rows(c,t,"SELECT RowVersion AS revision FROM learning.Assignment WHERE SchoolId=@s AND AssignmentId=@id;",ct,ps);
        await t.CommitAsync(ct);
        return new
        {
            id = x.Id,
            revision=saved[0]["revision"]
        };
    }
    public async Task<object> Decide(AccountSession a, Guid school, Guid id, bool resource, LearningDecision x, CancellationToken ct)
    {
        Teacher(a);
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, Permission(a, resource), ct);
        await Lock(c, t, school, id, ct);
        var item = await Find(c, t, a, school, id, scope.Today, ct, resource);
        Revision((string)item["revision"]!, x.Revision);
        var status = (string)item["status"]!;
        var next = (resource, status, x.Action) switch
        {
            (false, "draft", "publish") => "published",
            (false, "published", "close") => "closed",
            (false, "closed", "archive") => "archived",
            (true, "draft", "publish") => "published",
            (true, "published", "archive") => "archived",
            _ => throw new OperationProblem(409, "الإجراء لا يناسب الحالة الحالية.")
        };
        if (x.Action == "publish")
            await Teaching(c, t, a, school, (Guid)item["teachingAssignmentId"]!, scope.Today, ct);
        await Exec(c, t, resource ? "UPDATE learning.Resource SET Status=@status,PublishedAtUtc=CASE WHEN @status='published' THEN SYSUTCDATETIME() ELSE PublishedAtUtc END WHERE SchoolId=@s AND ResourceId=@id;" : "UPDATE learning.Assignment SET Status=@status,PublishedOnSchoolDate=CASE WHEN @status='published' THEN @today ELSE PublishedOnSchoolDate END WHERE SchoolId=@s AND AssignmentId=@id;", ct, Ps(a, school, scope.Today, id).Append(("@status", SqlDbType.VarChar, (object?)next)).ToArray());
        var guardianNotifications=0;
        if(!resource&&x.Action=="publish")guardianNotifications=await NotifyGuardians(c,t,school,id,scope.Today,ct);
        await Audit(c, t, a, school, scope.Org, (resource ? "resource." : "assignment.") + x.Action, resource ? "learning.Resource" : "learning.Assignment", id, new
        {
            status = next
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id,
            status = next,
            guardianNotifications
        };
    }
    public async Task<object> SaveResource(AccountSession a, Guid school, ResourceInput x, bool update, CancellationToken ct)
    {
        Teacher(a);
        School(a, school);
        Text(x.Title, 200, "عنوان المصدر");
        Files(x.FileIds);
        if (x.Id == Guid.Empty || x.Description?.Length > 2000 || !new[] { "book", "document", "video", "link", "worksheet", "other" }.Contains(x.Type))
            throw new OperationProblem(400, "تحقق من بيانات المصدر.");
        var url = string.IsNullOrWhiteSpace(x.Url) ? null : x.Url.Trim();
        if (url is not null && (url.Length > 2048 || !Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme is not ("https" or "http") || !string.IsNullOrEmpty(uri.UserInfo)))
            throw new OperationProblem(400, "أدخل رابط HTTP أو HTTPS صالحًا دون بيانات دخول.");
        if (url is null && x.FileIds.Count == 0)
            throw new OperationProblem(400, "أرفق ملفًا أو رابطًا للمصدر.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, Permission(a, true), ct);
        await Lock(c, t, school, x.Id, ct);
        var teaching = await Teaching(c, t, a, school, x.TeachingAssignmentId, scope.Today, ct);
        if (update)
        {
            var row = await Find(c, t, a, school, x.Id, scope.Today, ct, true);
            Revision((string)row["revision"]!, x.Revision);
            if ((string)row["status"]! != "draft")
                throw new OperationProblem(409, "المصدر المنشور مقفل؛ أنشئ إصدارًا جديدًا.");
        }
        await CheckFiles(c, t, a, school, x.FileIds, ct);
        var ps = Ps(a, school, scope.Today, x.Id).Concat(new (string, SqlDbType, object?)[] { ("@ta", SqlDbType.UniqueIdentifier, x.TeachingAssignmentId), ("@subject", SqlDbType.UniqueIdentifier, teaching["subjectId"]), ("@title", SqlDbType.NVarChar, x.Title.Trim()), ("@text", SqlDbType.NVarChar, x.Description), ("@type", SqlDbType.VarChar, x.Type), ("@url", SqlDbType.NVarChar, url) }).ToArray();
        await Exec(c, t, update ? "DELETE learning.ResourceFile WHERE SchoolId=@s AND ResourceId=@id;UPDATE learning.Resource SET SubjectId=@subject,Title=@title,Description=@text,ResourceType=@type,ExternalUrl=@url,TargetTeachingAssignmentId=@ta WHERE SchoolId=@s AND ResourceId=@id;" : "INSERT learning.Resource(ResourceId,SchoolId,SubjectId,Title,Description,ResourceType,Visibility,TargetTeachingAssignmentId,ExternalUrl,CreatedByUserId)VALUES(@id,@s,@subject,@title,@text,@type,'assignment',@ta,@url,@u);", ct, ps);
        foreach (var f in x.FileIds)
            await Exec(c, t, "INSERT learning.ResourceFile(SchoolId,ResourceId,FileObjectId)VALUES(@s,@id,@f);", ct, ps.Append(("@f", SqlDbType.UniqueIdentifier, (object?)f)).ToArray());
        await Audit(c, t, a, school, scope.Org, "resource.saved", "learning.Resource", x.Id, new
        {
            fileCount = x.FileIds.Count
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id = x.Id
        };
    }
}
