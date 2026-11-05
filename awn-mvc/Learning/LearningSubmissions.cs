using System.Data;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Learning;

public sealed partial class LearningService
{
    private static async Task<List<Dictionary<string, object?>>> SubmissionRows(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, Guid assignment, Guid? submission, DateOnly today, CancellationToken ct)
        => await Rows(c, t, "SELECT s.SubmissionId AS id,s.Status AS status,s.CurrentRevisionNo AS currentRevisionNo,s.RowVersion AS revision,CONCAT(p.GivenName,N' ',p.FamilyName) AS studentName FROM learning.Submission s JOIN people.StudentEnrollment en ON en.EnrollmentId=s.EnrollmentId JOIN people.StudentProfile st ON st.StudentId=en.StudentId JOIN people.Person p ON p.PersonId=st.PersonId WHERE s.SchoolId=@s AND s.AssignmentId=@id AND(@submission IS NULL OR s.SubmissionId=@submission) " + (a.Role == "student" ? "AND EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@u AND u.PersonId=st.PersonId)" : ""), ct, Ps(a, school, today, assignment).Append(("@submission", SqlDbType.UniqueIdentifier, (object?)submission)).ToArray());
    public async Task<object> Submission(AccountSession a, Guid school, Guid assignment, Guid? id, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, Permission(a), ct);
        var item = await Find(c, null, a, school, assignment, scope.Today, ct);
        if (a.Role == "teacher" && id is null)
            throw new OperationProblem(400, "اختر تسليم الطالب.");
        var found = await SubmissionRows(c, null, a, school, assignment, id, scope.Today, ct);
        if (found.Count == 0)
        {
            if (id is not null)
                throw new OperationProblem(404, "التسليم غير متاح.");
            return new
            {
                item,
                submission = (object?)null,
                revisions = Array.Empty<object>()
            };
        }
        if (found.Count != 1)
            throw new OperationProblem(409, "توجد تسليمات تاريخية متعددة لهذا الطالب؛ راجع مسؤول المدرسة قبل المتابعة.");
        var sid = (Guid)found[0]["id"]!;
        var ps = Ps(a, school, scope.Today, sid).Append(("@teacher", SqlDbType.Bit, (object?)(a.Role == "teacher"))).ToArray();
        var history = await Rows(c, null, "SELECT TOP(200) r.SubmissionRevisionId AS id,r.RevisionNo AS number,r.TextAnswer AS text,r.CreatedAtUtc AS savedAt,r.SubmittedAtUtc AS submittedAt,CASE WHEN r.SubmittedAtUtc>a.DueAtUtc THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END AS late,v.Decision AS decision,CASE WHEN @teacher=1 OR v.ReleasedAtUtc IS NOT NULL THEN v.Score END AS score,CASE WHEN @teacher=1 OR v.ReleasedAtUtc IS NOT NULL OR v.Decision='returned' THEN v.Feedback END AS feedback,v.ReleasedAtUtc AS releasedAt FROM learning.SubmissionRevision r JOIN learning.Submission s ON s.SubmissionId=r.SubmissionId JOIN learning.Assignment a ON a.AssignmentId=s.AssignmentId LEFT JOIN learning.SubmissionReview v ON v.SchoolId=r.SchoolId AND v.SubmissionRevisionId=r.SubmissionRevisionId WHERE r.SchoolId=@s AND r.SubmissionId=@id ORDER BY r.RevisionNo DESC;", ct, ps);
        foreach (var row in history)
            row["files"] = await Attachments(c, null, school, (Guid)row["id"]!, "submission", ct);
        return new
        {
            item,
            submission = found[0],
            revisions = history,
            historyLimit = 200
        };
    }
    public async Task<object> SaveSubmission(AccountSession a, Guid school, Guid assignment, SubmissionInput x, CancellationToken ct)
    {
        if (a.Role != "student")
            throw new OperationProblem(403, "التسليم للطالب فقط.");
        School(a, school);
        Files(x.FileIds);
        if (x.Text?.Length > 10000 || x.Submit && string.IsNullOrWhiteSpace(x.Text) && x.FileIds.Count == 0)
            throw new OperationProblem(400, "أدخل إجابة أو أرفق ملفًا قبل التسليم؛ الحد الأقصى للنص 10000 حرف.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "assignments.submit", ct);
        await Lock(c, t, school, assignment, ct);
        var item = await Find(c, t, a, school, assignment, scope.Today, ct);
        if ((string)item["status"]! != "published")
            throw new OperationProblem(409, "الواجب مغلق أمام حفظ التسليمات.");
        var enroll = await Rows(c, t, "SELECT en.EnrollmentId AS id FROM academic.TeachingAssignment ta JOIN people.StudentEnrollment en ON en.SchoolId=ta.SchoolId AND en.ClassSectionId=ta.ClassSectionId AND en.SchoolYearId=ta.SchoolYearId JOIN people.StudentProfile st ON st.StudentId=en.StudentId JOIN security.UserAccount u ON u.PersonId=st.PersonId WHERE ta.SchoolId=@s AND ta.TeachingAssignmentId=@id AND u.UserId=@u AND en.Status='active' AND @today BETWEEN en.StartDate AND COALESCE(en.EndDate,'99991231');", ct, Ps(a, school, scope.Today, (Guid)item["teachingAssignmentId"]!));
        if (enroll.Count != 1)
            throw new OperationProblem(409, "يلزم تسجيل فعال واحد في شعبة الواجب لحفظ التسليم.");
        var old = await SubmissionRows(c, t, a, school, assignment, null, scope.Today, ct);
        if (old.Count > 1)
            throw new OperationProblem(409, "توجد تسليمات متعددة تحتاج مراجعة.");
        var id = old.Count == 0 ? Guid.NewGuid() : (Guid)old[0]["id"]!;
        var number = old.Count == 0 ? 1 : (int)old[0]["currentRevisionNo"]! + 1;
        if (old.Count == 0)
        {
            if (!string.IsNullOrEmpty(x.Revision))
                throw new OperationProblem(409, "تغيرت حالة التسليم؛ حدّث الصفحة.");
        }
        else
        {
            Revision((string)old[0]["revision"]!, x.Revision);
            if ((string)old[0]["status"]! is not ("draft" or "returned"))
                throw new OperationProblem(409, "التسليم مثبت؛ يحتاج إعادة من المعلم قبل تعديله.");
        }
        await CheckFiles(c, t, a, school, x.FileIds, ct);
        var now = await Rows(c, t, "SELECT SYSUTCDATETIME() AS now;", ct);
        var submitted = (DateTime)now[0]["now"]!;
        var late = submitted > (DateTime)item["dueAt"]!;
        if (x.Submit && late && !(bool)item["allowLate"]!)
            throw new OperationProblem(409, "انتهى موعد التسليم وهذا الواجب لا يسمح بالتأخير.");
        var rid = Guid.NewGuid();
        var ps = Ps(a, school, scope.Today, id).Concat(new (string, SqlDbType, object?)[] { ("@a", SqlDbType.UniqueIdentifier, assignment), ("@en", SqlDbType.UniqueIdentifier, enroll[0]["id"]), ("@num", SqlDbType.Int, number), ("@rid", SqlDbType.UniqueIdentifier, rid), ("@text", SqlDbType.NVarChar, x.Text), ("@sent", SqlDbType.DateTime2, x.Submit ? submitted : null), ("@state", SqlDbType.VarChar, x.Submit ? (late ? "late" : "submitted") : "draft") }).ToArray();
        if (old.Count == 0)
            await Exec(c, t, "INSERT learning.Submission(SubmissionId,SchoolId,AssignmentId,EnrollmentId)VALUES(@id,@s,@a,@en);", ct, ps);
        else
            await Exec(c, t, "UPDATE learning.Submission SET CurrentRevisionNo=@num,Status='draft' WHERE SchoolId=@s AND SubmissionId=@id;", ct, ps);
        await Exec(c, t, "INSERT learning.SubmissionRevision(SubmissionRevisionId,SchoolId,SubmissionId,RevisionNo,TextAnswer,SubmittedAtUtc)VALUES(@rid,@s,@id,@num,@text,@sent);", ct, ps);
        foreach (var f in x.FileIds)
            await Exec(c, t, "INSERT learning.SubmissionRevisionFile(SchoolId,SubmissionRevisionId,FileObjectId)VALUES(@s,@rid,@f);", ct, ps.Append(("@f", SqlDbType.UniqueIdentifier, (object?)f)).ToArray());
        await Exec(c, t, "UPDATE learning.Submission SET Status=@state WHERE SchoolId=@s AND SubmissionId=@id;", ct, ps);
        await Audit(c, t, a, school, scope.Org, x.Submit ? "assignment.submitted" : "assignment.draft", "learning.Submission", id, new
        {
            revision = number,
            late = x.Submit && late
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id,
            number,
            late = x.Submit && late
        };
    }
    public async Task<object> Review(AccountSession a, Guid school, Guid assignment, Guid id, ReviewInput x, CancellationToken ct)
    {
        Teacher(a);
        School(a, school);
        if (x.Feedback?.Length > 3000 || x.Action is not ("grade" or "return" or "release") || x.Action == "return" && string.IsNullOrWhiteSpace(x.Feedback))
            throw new OperationProblem(400, "تحقق من إجراء التصحيح والملاحظة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, Permission(a), ct);
        await Lock(c, t, school, assignment, ct);
        var item = await Find(c, t, a, school, assignment, scope.Today, ct);
        var found = await SubmissionRows(c, t, a, school, assignment, id, scope.Today, ct);
        if (found.Count != 1)
            throw new OperationProblem(404, "التسليم غير متاح.");
        var s = found[0];
        Revision((string)s["revision"]!, x.Revision);
        var state = (string)s["status"]!;
        if (x.Action == "release" ? state != "graded" : state is not ("submitted" or "late"))
            throw new OperationProblem(409, "الإجراء لا يناسب حالة التسليم الحالية.");
        if (x.Action == "grade" && (x.Score is null || x.Score < 0 || x.Score > (decimal)item["maximumScore"]! || decimal.Round(x.Score.Value, 4) != x.Score))
            throw new OperationProblem(400, "العلامة خارج حدود الواجب.");
        var ps = Ps(a, school, scope.Today, id).Concat(new (string, SqlDbType, object?)[] { ("@num", SqlDbType.Int, s["currentRevisionNo"]), ("@decision", SqlDbType.VarChar, x.Action == "return" ? "returned" : "graded"), ("@score", SqlDbType.Decimal, x.Action == "grade" ? x.Score : null), ("@feedback", SqlDbType.NVarChar, x.Feedback) }).ToArray();
        if (x.Action == "release")
        {
            await using var cmd = Command(c, t, "UPDATE v SET ReleasedAtUtc=SYSUTCDATETIME() FROM learning.SubmissionReview v JOIN learning.SubmissionRevision r ON r.SubmissionRevisionId=v.SubmissionRevisionId WHERE r.SchoolId=@s AND r.SubmissionId=@id AND r.RevisionNo=@num AND v.Decision='graded' AND v.ReleasedAtUtc IS NULL;", ps);
            if (await cmd.ExecuteNonQueryAsync(ct) != 1)
                throw new OperationProblem(409, "النتيجة معلنة سابقًا أو غير مصححة.");
        }
        else
            await Exec(c, t, "INSERT learning.SubmissionReview(SchoolId,SubmissionRevisionId,Decision,Score,Feedback,ReviewedByUserId)SELECT @s,SubmissionRevisionId,@decision,@score,@feedback,@u FROM learning.SubmissionRevision WHERE SchoolId=@s AND SubmissionId=@id AND RevisionNo=@num AND SubmittedAtUtc IS NOT NULL;", ct, ps);
        await Exec(c, t, "UPDATE learning.Submission SET Status=@decision WHERE SchoolId=@s AND SubmissionId=@id;", ct, ps);
        await Audit(c, t, a, school, scope.Org, "assignment." + x.Action, "learning.Submission", id, new
        {
            revision = s["currentRevisionNo"]
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
}
