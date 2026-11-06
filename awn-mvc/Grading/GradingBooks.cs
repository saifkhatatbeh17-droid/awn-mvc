using System.Data;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Grading;

public sealed partial class GradingService
{
    private static void Teacher(AccountSession a)
    {
        if (a.Role != "teacher")
            throw new OperationProblem(403, "إعداد السجل وإدخال العلامات للمعلم فقط.");
    }
    private static void Editable(Dictionary<string, object?> b, int expected)
    {
        if (expected <= 0 || (int)b["revision"]! != expected)
            throw new OperationProblem(409, "تغير السجل؛ احتفظ بالقيم وحدّث البيانات قبل الحفظ.");
        if ((string)b["status"]! is not ("draft" or "returned"))
            throw new OperationProblem(409, "السجل مقفل أمام إدخال العلامات في حالته الحالية.");
    }
    public async Task<object> Books(AccountSession a, Guid school, int offset, int limit, CancellationToken ct)
    {
        School(a, school);
        Paging(offset, limit);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, BookPermission(a), ct);
        var from = BookJoin + " WHERE b.SchoolId=@s AND " + BookAccess(a);
        var ps = Ps(a, school, scope.Today).Concat(new (string, SqlDbType, object?)[] { ("@off", SqlDbType.Int, offset), ("@lim", SqlDbType.Int, limit) }).ToArray();
        var count = await Rows(c, null, "SELECT COUNT(*) AS n" + from, ct, ps);
        return new
        {
            records = await Rows(c, null, "SELECT " + BookCols + from + " ORDER BY b.CreatedAtUtc DESC,b.GradebookId OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;", ct, ps),
            total = count[0]["n"],
            offset,
            limit
        };
    }
    public async Task<object> GetBook(AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, BookPermission(a), ct);
        var b = await Book(c, null, a, school, id, scope.Today, ct);
        var policy = (Guid)b["policyId"]!;
        var ps = Ps(a, school, scope.Today, id);
        return new
        {
            item = b,
            homeroomApproval = await HomeroomApproval(c,null,school,id,ct),
            components = await Components(c, null, school, policy, ct),
            levels = await Rows(c, null, "SELECT Name AS name FROM assessment.GradingLevel WHERE SchoolId=@s AND GradingPolicyId=@p ORDER BY SortOrder;", ct, ps.Append(("@p", SqlDbType.UniqueIdentifier, (object?)policy)).ToArray()),
            roster = await Rows(c, null, "SELECT r.EnrollmentId AS id,r.StudentName AS name,r.StudentCode AS code,e.Status AS enrollmentStatus FROM assessment.GradebookEnrollment r JOIN people.StudentEnrollment e ON e.EnrollmentId=r.EnrollmentId WHERE r.SchoolId=@s AND r.GradebookId=@id ORDER BY r.StudentName,r.EnrollmentId;", ct, ps),
            grades = await Rows(c, null, "SELECT EnrollmentId AS enrollmentId,GradingComponentId AS componentId,Score AS score,DescriptiveLevel AS level,Feedback AS feedback,SourceExamId AS sourceExamId FROM assessment.GradeItem WHERE SchoolId=@s AND GradebookId=@id;", ct, ps),
            history = await Rows(c, null, "SELECT TOP(100) FromStatus AS fromStatus,ToStatus AS status,Note AS note,OccurredAtUtc AS at,Revision AS revision FROM assessment.GradebookWorkflowEvent WHERE SchoolId=@s AND GradebookId=@id ORDER BY Revision DESC,OccurredAtUtc DESC;", ct, ps),
            changes = await Rows(c, null, "SELECT TOP(100) r.EnrollmentId AS enrollmentId,r.GradingComponentId AS componentId,c.Name AS componentName,e.StudentName AS studentName,r.Score AS score,r.DescriptiveLevel AS level,r.Feedback AS feedback,r.ActionCode AS action,r.CreatedAtUtc AS at FROM assessment.GradeItemRevision r JOIN assessment.GradingComponent c ON c.GradingComponentId=r.GradingComponentId JOIN assessment.GradebookEnrollment e ON e.SchoolId=r.SchoolId AND e.GradebookId=r.GradebookId AND e.EnrollmentId=r.EnrollmentId WHERE r.SchoolId=@s AND r.GradebookId=@id ORDER BY r.CreatedAtUtc DESC,r.GradeItemRevisionId DESC;", ct, ps),
            publications = await Rows(c, null, "SELECT GradePublicationId AS id,VersionNo AS version,PublishedAtUtc AS at,RevokedAtUtc AS revokedAt FROM assessment.GradePublication WHERE SchoolId=@s AND GradebookId=@id AND SealedAtUtc IS NOT NULL ORDER BY VersionNo DESC;", ct, ps),
            reopenRequests = await Rows(c, null, "SELECT ReopenRequestId AS id,Reason AS reason,Status AS status,DecisionNote AS note,RequestedAtUtc AS at FROM assessment.ReopenRequest WHERE SchoolId=@s AND GradebookId=@id ORDER BY RequestedAtUtc DESC,ReopenRequestId;", ct, ps)
        };
    }
    public async Task<object> CreateBook(AccountSession a, Guid school, BookInput x, CancellationToken ct, bool ensureSheet = false)
    {
        Teacher(a);
        School(a, school);
        if (x.Id == Guid.Empty || x.TeachingAssignmentId == Guid.Empty || x.PolicyId == Guid.Empty)
            throw new OperationProblem(400, "اختر إسناد التدريس والسياسة المعتمدة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, BookPermission(a), ct);
        await Lock(c, t, school, "assignment:" + x.TeachingAssignmentId, ct);
        var ps = Ps(a, school, scope.Today, x.Id).Concat(new (string, SqlDbType, object?)[] { ("@ta", SqlDbType.UniqueIdentifier, x.TeachingAssignmentId), ("@p", SqlDbType.UniqueIdentifier, x.PolicyId) }).ToArray();
        var valid = await Rows(c, t, "SELECT ta.TeachingAssignmentId FROM academic.TeachingAssignment ta JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN academic.GradeLevel g ON g.GradeLevelId=cl.GradeLevelId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId JOIN assessment.GradingPolicy p ON p.SchoolId=ta.SchoolId AND p.GradingPolicyId=@p AND p.SchoolYearId=ta.SchoolYearId AND p.TermId=ta.TermId AND p.StageId=g.StageId AND(p.GradeLevelId IS NULL OR p.GradeLevelId=cl.GradeLevelId) AND(p.SubjectId IS NULL OR p.SubjectId=ta.SubjectId) WHERE ta.SchoolId=@s AND ta.TeachingAssignmentId=@ta AND ta.Status='active' AND term.Status IN('planned','active') AND y.Status IN('planned','active') AND p.Status='approved' AND " + Owner, ct, ps);
        if (valid.Count != 1)
            throw new OperationProblem(404, "الإسناد أو السياسة المعتمدة غير متاحين أو غير متوافقين.");
        if (ensureSheet)
        {
            var mapped = await Rows(c,t,"SELECT COUNT(*) AS n FROM assessment.GradingComponent WHERE SchoolId=@s AND GradingPolicyId=@p AND RegistrySlot IN('month1','month2','participation','final_exam') AND MaximumScore IS NOT NULL AND EXISTS(SELECT 1 FROM assessment.GradingPolicy p WHERE p.SchoolId=@s AND p.GradingPolicyId=@p AND p.AssessmentMode='weighted');",ct,ps);
            var other = await Rows(c,t,"SELECT COUNT(*) AS n FROM assessment.GradingComponent WHERE SchoolId=@s AND GradingPolicyId=@p;",ct,ps);
            if ((int)mapped[0]["n"]! != 4 || (int)other[0]["n"]! != 4)
                throw new OperationProblem(409,"يلزم اعتماد سياسة فصلية تربط الشهر الأول والثاني والمشاركة والنهائي.");
            var prior = await Rows(c,t,"SELECT TOP(1) GradebookId AS id FROM assessment.Gradebook WHERE SchoolId=@s AND TeachingAssignmentId=@ta AND GradingPolicyId=@p ORDER BY CreatedAtUtc DESC,GradebookId;",ct,ps);
            if(prior.Count>0) { await t.CommitAsync(ct); return new { id=prior[0]["id"] }; }
        }
        await Exec(c, t, "EXEC assessment.CreateGradebook @SchoolId=@s,@GradebookId=@id,@TeachingAssignmentId=@ta,@GradingPolicyId=@p,@ActorUserId=@u;EXEC assessment.SyncGradebookRoster @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u;", ct, ps);
        await Audit(c, t, a, school, scope.Org, "grading.book.created", "assessment.Gradebook", x.Id, new
        {
            policy = x.PolicyId,
            assignment = x.TeachingAssignmentId
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id = x.Id
        };
    }
    private static async Task SaveCells(SqlConnection c, SqlTransaction t, AccountSession a, Guid school, Guid id, List<GradeCell> cells, CancellationToken ct)
    {
        if (cells is null || cells.Count is < 1 or > 100 || cells.Any(v => v is null) || cells.Select(v => (v.EnrollmentId, v.ComponentId)).Distinct().Count() != cells.Count)
            throw new OperationProblem(400, "أرسل بين علامة واحدة و100 علامة مختلفة.");
        await Exec(c, t, "EXEC sys.sp_set_session_context @key=N'Awn.GradingActor',@value=@u;", ct, ("@u", SqlDbType.UniqueIdentifier, a.Id));
        foreach (var v in cells)
        {
            if (v.Feedback?.Length > 2000 || v.Level?.Length > 100 || v.EnrollmentId == Guid.Empty || v.ComponentId == Guid.Empty || v.Score is not null && (v.Score < 0 || v.Score > 10000 || decimal.Round(v.Score.Value, 4) != v.Score))
                throw new OperationProblem(400, "تحقق من العلامة والملاحظة والطالب والمكون.");
            var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@en", SqlDbType.UniqueIdentifier, v.EnrollmentId), ("@c", SqlDbType.UniqueIdentifier, v.ComponentId), ("@score", SqlDbType.Decimal, v.Score), ("@level", SqlDbType.NVarChar, string.IsNullOrWhiteSpace(v.Level) ? null : v.Level.Trim()), ("@feedback", SqlDbType.NVarChar, string.IsNullOrWhiteSpace(v.Feedback) ? null : v.Feedback.Trim()), ("@u", SqlDbType.UniqueIdentifier, a.Id) };
            var component = await Rows(c, t, "SELECT co.MaximumScore AS maximumScore,co.GradingPolicyId AS policyId FROM assessment.GradingComponent co JOIN assessment.Gradebook b ON b.SchoolId=co.SchoolId AND b.GradingPolicyId=co.GradingPolicyId JOIN assessment.GradebookEnrollment e ON e.SchoolId=b.SchoolId AND e.GradebookId=b.GradebookId AND e.EnrollmentId=@en WHERE b.SchoolId=@s AND b.GradebookId=@id AND co.GradingComponentId=@c;", ct, ps);
            if (component.Count != 1)
                throw new OperationProblem(404, "الطالب أو المكون ليس ضمن سجل العلامات.");
            bool clear = v.Score is null && string.IsNullOrWhiteSpace(v.Level);
            if (clear && !string.IsNullOrWhiteSpace(v.Feedback))
                throw new OperationProblem(400, "الملاحظة تحتاج علامة أو مستوى وصفي.");
            if (!clear)
            {
                var max = component[0]["maximumScore"];
                if (max is decimal numeric && (v.Score is null || v.Score > numeric || !string.IsNullOrWhiteSpace(v.Level)) || max is null && (v.Score is not null || string.IsNullOrWhiteSpace(v.Level)))
                    throw new OperationProblem(400, "العلامة أو المستوى لا يطابق المكون.");
                if (max is null)
                {
                    var level = await Rows(c, t, "SELECT Name FROM assessment.GradingLevel WHERE SchoolId=@s AND GradingPolicyId=@p AND Name=@level;", ct, ps.Append(("@p", SqlDbType.UniqueIdentifier, component[0]["policyId"])).ToArray());
                    if (level.Count != 1)
                        throw new OperationProblem(400, "اختر مستوى من مستويات السياسة المعتمدة.");
                }
            }
            await Exec(c, t, clear ? "DELETE assessment.GradeItem WHERE SchoolId=@s AND GradebookId=@id AND EnrollmentId=@en AND GradingComponentId=@c;" : "UPDATE assessment.GradeItem SET SourceExamId=NULL,Score=@score,DescriptiveLevel=@level,Feedback=@feedback,UpdatedByUserId=@u,UpdatedAtUtc=SYSUTCDATETIME() WHERE SchoolId=@s AND GradebookId=@id AND EnrollmentId=@en AND GradingComponentId=@c;IF @@ROWCOUNT=0 INSERT assessment.GradeItem(SchoolId,GradebookId,EnrollmentId,GradingComponentId,Score,DescriptiveLevel,Feedback,UpdatedByUserId)VALUES(@s,@id,@en,@c,@score,@level,@feedback,@u);", ct, ps);
        }
        await Exec(c, t, "EXEC sys.sp_set_session_context @key=N'Awn.GradingActor',@value=NULL;", ct);
    }
    public async Task<object> SaveGrades(AccountSession a, Guid school, Guid id, GradeSet x, CancellationToken ct, bool wholeSheet = false)
    {
        Teacher(a);
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, BookPermission(a), ct);
        await Lock(c, t, school, id.ToString(), ct);
        var b = await Book(c, t, a, school, id, scope.Today, ct);
        Editable(b, x.Revision);
        if (wholeSheet)
        {
            if(x.Cells is null || x.Cells.Count is <1 or >20000 || x.Cells.Any(v=>v is null) || x.Cells.Select(v=>(v.EnrollmentId,v.ComponentId)).Distinct().Count()!=x.Cells.Count)
                throw new OperationProblem(400,"تحقق من خلايا كشف العلامات.");
            foreach(var part in x.Cells.Chunk(100)) await SaveCells(c,t,a,school,id,part.ToList(),ct);
        }
        else await SaveCells(c, t, a, school, id, x.Cells, ct);
        await Exec(c, t, "EXEC assessment.TouchGradebook @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u,@ExpectedRevision=@v;", ct, Ps(a, school, scope.Today, id).Append(("@v", SqlDbType.Int, (object?)x.Revision)).ToArray());
        await Audit(c, t, a, school, scope.Org, "grading.marks.saved", "assessment.Gradebook", id, new
        {
            cells = x.Cells.Count
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id, revision=x.Revision+1
        };
    }
    public async Task<object> DecideBook(AccountSession a, Guid school, Guid id, BookDecision x, CancellationToken ct)
    {
        School(a, school);
        Text(x.Note, 2000, "سبب الإجراء");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, BookPermission(a), ct);
        await Lock(c, t, school, id.ToString(), ct);
        var b = await Book(c, t, a, school, id, scope.Today, ct);
        if (x.Revision <= 0 || (int)b["revision"]! != x.Revision)
            throw new OperationProblem(409, "تغير السجل؛ حدّثه قبل اعتماد الإجراء.");
        var state = (string)b["status"]!;
        var command = (a.Role, x.Action, state) switch
        {
            ("teacher", "sync", "draft" or "returned") => "sync",
            ("teacher", "submit", "draft" or "returned") => "submitted",
            ("supervisor", "review", "submitted") => "reviewed",
            ("supervisor", "return", "submitted") => "returned",
            ("principal", "approve", "reviewed") => "approved",
            ("principal", "return", "reviewed" or "approved") => "returned",
            ("principal", "publish", "approved") => "publish",
            ("teacher", "request-reopen", "locked") => "request-reopen",
            ("principal", "approve-reopen" or "reject-reopen", "locked") => x.Action,
            _ => throw new OperationProblem(409, "الإجراء لا يناسب دورك أو حالة السجل.")
        };
        await RequireHomeroom(c,t,a,school,id,command,ct);
        if (a.Role is "supervisor" or "principal")
        {
            var own = await Rows(c, t, "SELECT ta.TeachingAssignmentId FROM academic.TeachingAssignment ta WHERE ta.SchoolId=@s AND ta.TeachingAssignmentId=@ta AND " + Owner, ct, Ps(a, school, scope.Today, id).Append(("@ta", SqlDbType.UniqueIdentifier, b["teachingAssignmentId"])).ToArray());
            if (own.Count > 0)
                throw new OperationProblem(403, "مراجعة واعتماد السجل تتطلب شخصًا مستقلًا عن معلمه.");
        }
        var ps = Ps(a, school, scope.Today, id).Concat(new (string, SqlDbType, object?)[] { ("@v", SqlDbType.Int, x.Revision), ("@note", SqlDbType.NVarChar, x.Note.Trim()), ("@status", SqlDbType.VarChar, command) }).ToArray();
        if (command is "submitted" or "reviewed" or "approved" or "publish")
        {
            var missing = await Rows(c, t, "SELECT COUNT(*) AS n FROM assessment.GradebookEnrollment e CROSS JOIN assessment.GradingComponent co LEFT JOIN assessment.GradeItem g ON g.SchoolId=e.SchoolId AND g.GradebookId=e.GradebookId AND g.EnrollmentId=e.EnrollmentId AND g.GradingComponentId=co.GradingComponentId WHERE e.SchoolId=@s AND e.GradebookId=@id AND co.GradingPolicyId=@p AND(co.IsRequired=1 OR co.MaximumScore IS NOT NULL) AND g.GradeItemId IS NULL;", ct, ps.Append(("@p", SqlDbType.UniqueIdentifier, b["policyId"])).ToArray());
            var count = await Rows(c, t, "SELECT COUNT(*) AS n FROM assessment.GradebookEnrollment WHERE SchoolId=@s AND GradebookId=@id;", ct, ps);
            if ((int)count[0]["n"]! == 0 || (int)missing[0]["n"]! > 0)
                throw new OperationProblem(409, "أكمل العلامات المطلوبة لكل طلاب السجل؛ الفراغ لا يتحول إلى صفر.");
        }
        if (command == "sync")
            await Exec(c, t, "EXEC assessment.SyncGradebookRoster @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u;EXEC assessment.TouchGradebook @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u,@ExpectedRevision=@v;", ct, ps);
        else if(command=="returned"&&state=="approved")
            await Exec(c,t,"EXEC assessment.ReturnApprovedGradebook @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u,@ExpectedRevision=@v,@Note=@note;",ct,ps);
        else if (command == "publish")
            await Exec(c, t, "EXEC assessment.PublishGradebook @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u,@ExpectedRevision=@v;", ct, ps);
        else if (command == "request-reopen")
            await Exec(c, t, "EXEC assessment.RequestGradebookReopen @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u,@Reason=@note;", ct, ps);
        else if (command is "approve-reopen" or "reject-reopen")
        {
            var pending = await Rows(c, t, "SELECT ReopenRequestId AS id,RequestedByUserId AS actor FROM assessment.ReopenRequest WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND GradebookId=@id AND Status='submitted';", ct, ps);
            if (pending.Count != 1)
                throw new OperationProblem(409, "لا يوجد طلب إعادة فتح معلّق.");
            if ((Guid)pending[0]["actor"]! == a.Id)
                throw new OperationProblem(403, "اعتماد إعادة الفتح يحتاج شخصًا مستقلًا عن الطالب له.");
            await Exec(c, t, "EXEC assessment.DecideGradebookReopen @SchoolId=@s,@ReopenRequestId=@r,@ActorUserId=@u,@Approve=@yes,@Note=@note;", ct, ps.Concat(new (string, SqlDbType, object?)[] { ("@r", SqlDbType.UniqueIdentifier, pending[0]["id"]), ("@yes", SqlDbType.Bit, command == "approve-reopen") }).ToArray());
        }
        else
            await Exec(c, t, "EXEC assessment.TransitionGradebook @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u,@ExpectedRevision=@v,@ToStatus=@status,@Note=@note;", ct, ps);
        if(command=="reviewed")
            await Exec(c,t,"INSERT learning.Notification(SchoolId,RecipientUserId,Title,Body) SELECT @s,u.UserId,N'اعتماد المشرف لكشف العلامات',@reviewBody FROM security.UserAccount u WHERE u.Status='active' AND u.UserId<>@u AND EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId WHERE ur.UserId=u.UserId AND ur.SchoolId=@s AND r.Code='principal' AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())) AND security.HasSchoolPermission(u.UserId,@s,'grades.publish')=1;",ct,ps.Append(("@reviewBody",SqlDbType.NVarChar,(object?)$"اعتمد المشرف كشف {b["subjectName"]} للشعبة {b["className"]} بعد تدقيق مربي الصف. الكشف جاهز للاعتماد النهائي من مدير المدرسة.")).ToArray());
        await Audit(c, t, a, school, scope.Org, "grading.book." + x.Action, "assessment.Gradebook", id, new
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
