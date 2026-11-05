using System.Data;
using System.Text.Json;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Assessment;

public sealed partial class ExamService
{
    public async Task<object> SaveAnswers(AccountSession a, Guid school, Guid id, AnswerSet x, CancellationToken ct)
    {
        if (a.Role != "student")
            throw new OperationProblem(403, "حفظ الإجابة للطالب صاحب المحاولة فقط.");
        if (x.Answers is null || x.Answers.Count > 200 || x.Answers.Any(r => r is null) || x.Answers.Select(r => r.ExamQuestionId).Distinct().Count() != x.Answers.Count)
            throw new OperationProblem(400, "مجموعة الإجابات غير صالحة.");
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, Permission(a), ct);
        var found = await AttemptRow(c, t, a, school, id, scope.Today, ct);
        await Lock(c, t, school, (Guid)found["examId"]!, ct);
        var row = await AttemptRow(c, t, a, school, id, scope.Today, ct);
        if ((string)row["status"]! != "in_progress")
        {
            if (x.Submit)
            {
                await t.CommitAsync(ct);
                return new
                {
                    id,
                    alreadySubmitted = true
                };
            }
            throw new OperationProblem(409, "المحاولة مسلمة ولا تقبل تغيير الإجابات.");
        }
        if ((DateTime)row["deadline"]! <= DateTime.UtcNow || (string)row["examStatus"]! != "published")
        {
            await Finalize(c, t, school, id, ct);
            await Audit(c, t, a, school, scope.Org, "exam.attempt.expired", "assessment.ExamAttempt", id, new
            {
                lateAnswersAccepted = false
            }, ct);
            await t.CommitAsync(ct);
            return new
            {
                id,
                expired = true
            };
        }
        var eligibility = await Rows(c, t, "SELECT COUNT(*) AS total FROM assessment.ExamAttempt x JOIN people.StudentEnrollment en ON en.EnrollmentId=x.EnrollmentId JOIN people.StudentProfile st ON st.StudentId=en.StudentId WHERE x.SchoolId=@s AND x.ExamAttemptId=@id AND en.Status='active' AND st.Status='active' AND @today BETWEEN en.StartDate AND COALESCE(en.EndDate,'99991231');", ct, Ps(a, school, scope.Today, id));
        if (Convert.ToInt32(eligibility[0]["total"]) != 1)
            throw new OperationProblem(403, "لم يعد تسجيل الطالب فعالًا للإجابة عن هذه المحاولة.");
        Revision((string)row["revision"]!, x.Revision);
        var questions = await ResponseRows(c, t, school, id, ct);
        foreach (var answer in x.Answers)
        {
            var q = questions.FirstOrDefault(r => (Guid)r["questionId"]! == answer.ExamQuestionId) ?? throw new OperationProblem(404, "أحد الأسئلة لا ينتمي إلى المحاولة.");
            var type = (string)q["type"]!;
            var value = answer.Answer;
            if (value.ValueKind != JsonValueKind.Null)
            {
                if (type == "text")
                {
                    if (value.ValueKind != JsonValueKind.String || value.GetString()!.Length > 10000)
                        throw new OperationProblem(400, "الإجابة النصية لا تتجاوز 10000 حرف.");
                }
                else if (type == "numeric")
                {
                    if (value.ValueKind != JsonValueKind.Number || !value.TryGetDecimal(out var n) || n < -1000000000m || n > 1000000000m)
                        throw new OperationProblem(400, "الإجابة الرقمية غير صالحة.");
                }
                else
                {
                    if (value.ValueKind != JsonValueKind.Array || value.GetArrayLength() > 20 || value.EnumerateArray().Any(v => v.ValueKind != JsonValueKind.String))
                        throw new OperationProblem(400, "أرسل رموز الخيارات المختارة فقط.");
                    var selected = value.EnumerateArray().Select(v => v.GetString()).ToList();
                    if (selected.Count != selected.Distinct(StringComparer.Ordinal).Count() || type == "single_choice" && selected.Count > 1)
                        throw new OperationProblem(400, "خيارات الإجابة مكررة أو تتجاوز الاختيار المفرد.");
                    var options = await Rows(c, t, "SELECT Code AS code FROM assessment.QuestionOption WHERE SchoolId=@s AND QuestionId=@q;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@q", SqlDbType.UniqueIdentifier, q["sourceQuestionId"]));
                    if (selected.Any(code => !options.Any(o => (string)o["code"]! == code)))
                        throw new OperationProblem(400, "أحد الخيارات غير متاح للسؤال.");
                }
            }
            var raw = JsonSerializer.Serialize(new
            {
                value
            });
            var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@attempt", SqlDbType.UniqueIdentifier, id), ("@exam", SqlDbType.UniqueIdentifier, row["examId"]), ("@question", SqlDbType.UniqueIdentifier, answer.ExamQuestionId), ("@answer", SqlDbType.NVarChar, raw) };
            if (q["responseId"] is null)
                await Exec(c, t, "INSERT assessment.ExamResponse(SchoolId,ExamAttemptId,ExamId,ExamQuestionId,AnswerJson)VALUES(@s,@attempt,@exam,@question,@answer);", ct, ps);
            else
                await Exec(c, t, "UPDATE assessment.ExamResponse SET AnswerJson=@answer WHERE SchoolId=@s AND ExamAttemptId=@attempt AND ExamQuestionId=@question;", ct, ps);
        }
        await Exec(c, t, "UPDATE assessment.ExamAttempt SET StartedAtUtc=StartedAtUtc WHERE SchoolId=@s AND ExamAttemptId=@id;", ct, Ps(a, school, scope.Today, id));
        if (x.Submit)
            await Finalize(c, t, school, id, ct);
        await Audit(c, t, a, school, scope.Org, x.Submit ? "exam.attempt.submitted" : "exam.answers.saved", "assessment.ExamAttempt", id, new
        {
            answers = x.Answers.Count
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
    public async Task<object> Grade(AccountSession a, Guid school, Guid id, GradingInput x, CancellationToken ct)
    {
        if (a.Role != "teacher")
            throw new OperationProblem(403, "التصحيح للمعلم صاحب الإسناد فقط.");
        Text(x.Note, 3000, "ملاحظة اعتماد التصحيح");
        if (x.Scores is null || x.Scores.Count > 200 || x.Scores.Any(r => r is null) || x.Scores.Select(r => r.ExamResponseId).Distinct().Count() != x.Scores.Count)
            throw new OperationProblem(400, "سجلات التصحيح غير صالحة.");
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, Permission(a), ct);
        var found = await AttemptRow(c, t, a, school, id, scope.Today, ct);
        await Lock(c, t, school, (Guid)found["examId"]!, ct);
        var attempt = await AttemptRow(c, t, a, school, id, scope.Today, ct);
        Revision((string)attempt["revision"]!, x.Revision);
        if (attempt["released"] is not null)
            throw new OperationProblem(409, "النتائج معلنة؛ التصحيح التاريخي يحتاج مسار إعادة فتح مستقل.");
        if ((string)attempt["status"]! == "in_progress")
        {
            if ((DateTime)attempt["deadline"]! > DateTime.UtcNow)
                throw new OperationProblem(409, "الطالب لم يسلّم محاولته ولم ينته وقتها.");
            throw new OperationProblem(409, "انتهى وقت المحاولة. أغلق الاختبار أو سلّم المحاولة ثم حدّث الكشف قبل التصحيح.");
        }
        if ((string)attempt["status"]! is not ("submitted" or "graded"))
            throw new OperationProblem(409, "المحاولة غير متاحة للتصحيح.");
        var rows = await ResponseRows(c, t, school, id, ct);
        if (rows.Count != x.Scores.Count || rows.Any(r => r["responseId"] is null || !x.Scores.Any(v => v.ExamResponseId == (Guid)r["responseId"]!)))
            throw new OperationProblem(400, "يجب اعتماد درجة لكل إجابة في المحاولة.");
        foreach (var mark in x.Scores)
        {
            var row = rows.Single(r => (Guid)r["responseId"]! == mark.ExamResponseId);
            if (mark.Score < 0 || mark.Score > Convert.ToDecimal(row["maximumScore"]) || decimal.Round(mark.Score, 4) != mark.Score || mark.Feedback?.Length > 2000)
                throw new OperationProblem(400, "تحقق من درجة الإجابة وملاحظتها.");
            await Exec(c, t, "UPDATE assessment.ExamResponse SET Score=@score,Feedback=@feedback WHERE SchoolId=@s AND ExamResponseId=@response;INSERT assessment.ExamResponseRevision(SchoolId,ExamResponseId,Score,Feedback,GradedByUserId)VALUES(@s,@response,@score,@feedback,@u);", ct, Ps(a, school, scope.Today, id).Concat(new (string, SqlDbType, object?)[] { ("@response", SqlDbType.UniqueIdentifier, mark.ExamResponseId), ("@score", SqlDbType.Decimal, mark.Score), ("@feedback", SqlDbType.NVarChar, mark.Feedback) }).ToArray());
        }
        await Exec(c, t, "UPDATE assessment.ExamAttempt SET Status='graded',GradedAtUtc=SYSUTCDATETIME() WHERE SchoolId=@s AND ExamAttemptId=@id;", ct, Ps(a, school, scope.Today, id));
        await Audit(c, t, a, school, scope.Org, "exam.attempt.graded", "assessment.ExamAttempt", id, new
        {
            note = x.Note.Trim(),
            scores = x.Scores
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
}
