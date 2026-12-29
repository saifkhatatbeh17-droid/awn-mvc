using System.Data;
using System.Text.Json;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Assessment;

public sealed partial class ExamService
{
    public async Task<object> Decide(AccountSession a, Guid school, Guid id, ExamDecision x, CancellationToken ct)
    {
        if (a.Role is not ("teacher" or "supervisor"))
            throw new OperationProblem(403, "لا تملك صلاحية إدارة الاختبار.");
        Text(x.Note, 3000, "ملاحظة الإجراء");
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, Permission(a), ct);
        await Lock(c, t, school, id, ct);
        var e = await Find(c, t, a, school, id, scope.Today, ct);
        Revision((string)e["revision"]!, x.Revision);
        var status = (string)e["status"]!;
        var review = (string)e["reviewStatus"]!;
        var ps = Ps(a, school, scope.Today, id);
        string update;
        if (x.Action is "approve" or "return")
        {
            if (a.Role != "supervisor")
                throw new OperationProblem(403, "المراجعة للمشرف المسند فقط.");
            if (status != "draft" || review != "submitted")
                throw new OperationProblem(409, "الاختبار غير معروض للمراجعة.");
            var own = await Rows(c, t, "SELECT COUNT(*) AS total FROM people.EmployeeProfile em JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE em.EmployeeId=@employee AND u.UserId=@u;", ct, ps.Append(("@employee", SqlDbType.UniqueIdentifier, e["employeeId"])).ToArray());
            if (Convert.ToInt32(own[0]["total"]) > 0)
                throw new OperationProblem(403, "لا تراجع اختبارك بنفسك حتى لو كنت تحمل الدورين.");
            var decision = x.Action == "approve" ? "approved" : "returned";
            await Exec(c, t, "INSERT assessment.ExamReview(SchoolId,ExamId,ReviewCycle,Decision,Comments,ReviewedByUserId)VALUES(@s,@id,@cycle,@decision,@note,@u);", ct, ps.Concat(new (string, SqlDbType, object?)[] { ("@cycle", SqlDbType.Int, e["reviewCycle"]), ("@decision", SqlDbType.VarChar, decision), ("@note", SqlDbType.NVarChar, x.Note.Trim()) }).ToArray());
            update = "UPDATE assessment.Exam SET ReviewStatus='" + decision + "' WHERE SchoolId=@s AND ExamId=@id;";
        }
        else
        {
            if (a.Role != "teacher")
                throw new OperationProblem(403, "هذا الإجراء للمعلم صاحب الإسناد.");
            switch (x.Action)
            {
                case "submit":
                    if (status != "draft" || review is not ("draft" or "returned"))
                        throw new OperationProblem(409, "الاختبار ليس مسودة قابلة للإرسال.");
                    update = "UPDATE assessment.Exam SET ReviewStatus='submitted',ReviewCycle=ReviewCycle+1 WHERE SchoolId=@s AND ExamId=@id;";
                    break;
                case "publish":
                    var enabled = await Rows(c, t, "SELECT COUNT(*) AS total FROM academic.TeachingAssignment ta JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId WHERE ta.SchoolId=@s AND ta.TeachingAssignmentId=@assignment AND ta.Status='active' AND em.EmploymentStatus IN('active','on_leave') AND term.Status IN('active','planned') AND y.Status IN('active','planned');", ct, ps.Append(("@assignment", SqlDbType.UniqueIdentifier, e["assignmentId"])).ToArray());
                    if (Convert.ToInt32(enabled[0]["total"]) != 1)
                        throw new OperationProblem(409, "إسناد التدريس أو الفصل لم يعد فعالًا للنشر.");
                    if (status != "draft" || review != "approved" || (DateTime)e["closesAt"]! <= DateTime.UtcNow)
                        throw new OperationProblem(409, "يلزم اعتماد المشرف وموعد إغلاق مستقبلي قبل النشر.");
                    update = "UPDATE assessment.Exam SET Status='published' WHERE SchoolId=@s AND ExamId=@id;";
                    break;
                case "close":
                    if (status != "published")
                        throw new OperationProblem(409, "لا يمكن إغلاق اختبار غير منشور.");
                    var active = await Rows(c, t, "SELECT ExamAttemptId AS id FROM assessment.ExamAttempt WHERE SchoolId=@s AND ExamId=@id AND Status='in_progress';", ct, ps);
                    foreach (var row in active)
                        await Finalize(c, t, school, (Guid)row["id"]!, ct);
                    update = "UPDATE assessment.Exam SET Status='closed' WHERE SchoolId=@s AND ExamId=@id;";
                    break;
                case "release":
                    if (status != "closed" || e["resultsReleasedAt"] is not null)
                        throw new OperationProblem(409, "يلزم إغلاق الاختبار أولًا ولم يسبق إعلان نتائجه.");
                    var pending = await Rows(c, t, "SELECT COUNT(*) AS total FROM assessment.ExamAttempt WHERE SchoolId=@s AND ExamId=@id AND Status NOT IN('graded','void');", ct, ps);
                    if (Convert.ToInt32(pending[0]["total"]) > 0)
                        throw new OperationProblem(409, "راجع واعتمد تصحيح جميع المحاولات قبل إعلان النتائج.");
                    update = "UPDATE assessment.Exam SET ResultsReleasedAtUtc=SYSUTCDATETIME() WHERE SchoolId=@s AND ExamId=@id;";
                    break;
                default:
                    throw new OperationProblem(400, "الإجراء غير صالح.");
            }
        }
        await Exec(c, t, update, ct, ps);
        var notifications = x.Action == "publish"
            ? await NotifyExamAudience(c, t, school, id, scope.Today, ct)
            : 0;
        if(x.Action=="release") await awn_mvc.Grading.GradingService.SyncReleasedExam(c,t,a,school,id,scope.Today,ct);
        await Audit(c, t, a, school, scope.Org, "exam." + x.Action, "assessment.Exam", id, new
        {
            note = x.Note.Trim(),
            cycle = e["reviewCycle"]
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id,
            notifications
        };
    }
    private static async Task<List<Dictionary<string, object?>>> ResponseRows(SqlConnection c, SqlTransaction? t, Guid school, Guid attempt, CancellationToken ct) => await Rows(c, t, "SELECT eq.ExamQuestionId AS questionId,eq.QuestionId AS sourceQuestionId,eq.MaximumScore AS maximumScore,q.Prompt AS prompt,q.QuestionType AS type,q.AnswerKeyJson AS answerKey,r.ExamResponseId AS responseId,r.AnswerJson AS answer,r.Score AS score,r.Feedback AS feedback FROM assessment.ExamAttempt a JOIN assessment.ExamQuestion eq ON eq.SchoolId=a.SchoolId AND eq.ExamId=a.ExamId JOIN assessment.Question q ON q.QuestionId=eq.QuestionId LEFT JOIN assessment.ExamResponse r ON r.SchoolId=a.SchoolId AND r.ExamAttemptId=a.ExamAttemptId AND r.ExamQuestionId=eq.ExamQuestionId WHERE a.SchoolId=@s AND a.ExamAttemptId=@attempt ORDER BY eq.SortOrder;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@attempt", SqlDbType.UniqueIdentifier, attempt));
    private static async Task Finalize(SqlConnection c, SqlTransaction t, Guid school, Guid attempt, CancellationToken ct)
    {
        var rows = await ResponseRows(c, t, school, attempt, ct);
        foreach (var r in rows)
        {
            var answer = r["answer"] is string raw ? JsonSerializer.Deserialize<JsonElement>(raw).GetProperty("value") : default;
            var key = JsonSerializer.Deserialize<JsonElement>((string)r["answerKey"]!);
            var type = (string)r["type"]!;
            decimal? score = 0;
            if (answer.ValueKind is not (JsonValueKind.Undefined or JsonValueKind.Null))
            {
                if (type == "text")
                    score = null;
                else if (type == "numeric")
                {
                    var actual = answer.GetDecimal();
                    var expected = key.GetProperty("numericValue").GetDecimal();
                    var tolerance = key.GetProperty("tolerance").GetDecimal();
                    score = Math.Abs(actual - expected) <= tolerance ? Convert.ToDecimal(r["maximumScore"]) : 0;
                }
                else
                {
                    var selected = answer.EnumerateArray().Select(x => x.GetString()).OrderBy(x => x, StringComparer.Ordinal);
                    var correct = key.GetProperty("correctCodes").EnumerateArray().Select(x => x.GetString()).OrderBy(x => x, StringComparer.Ordinal);
                    score = selected.SequenceEqual(correct) ? Convert.ToDecimal(r["maximumScore"]) : 0;
                }
            }
            if (r["responseId"] is null)
                await Exec(c, t, "INSERT assessment.ExamResponse(SchoolId,ExamAttemptId,ExamId,ExamQuestionId,AnswerJson,Score)SELECT @s,@attempt,ExamId,@question,N'{\"value\":null}',@score FROM assessment.ExamAttempt WHERE SchoolId=@s AND ExamAttemptId=@attempt;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@attempt", SqlDbType.UniqueIdentifier, attempt), ("@question", SqlDbType.UniqueIdentifier, r["questionId"]), ("@score", SqlDbType.Decimal, score));
            else
                await Exec(c, t, "UPDATE assessment.ExamResponse SET Score=@score WHERE SchoolId=@s AND ExamResponseId=@response;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@response", SqlDbType.UniqueIdentifier, r["responseId"]), ("@score", SqlDbType.Decimal, score));
        }
        // The start time is the application's clock and this one the database's; a small adjustment between them must
        // not put a submission before its start (the table refuses that, and the student's answers would be lost).
        await Exec(c, t, "UPDATE assessment.ExamAttempt SET Status='submitted',SubmittedAtUtc=COALESCE(SubmittedAtUtc,CASE WHEN SYSUTCDATETIME()<StartedAtUtc THEN StartedAtUtc ELSE SYSUTCDATETIME() END) WHERE SchoolId=@s AND ExamAttemptId=@attempt AND Status='in_progress';", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@attempt", SqlDbType.UniqueIdentifier, attempt));
    }
    private static async Task<Dictionary<string, object?>> AttemptRow(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, Guid id, DateOnly today, CancellationToken ct)
    {
        var rows = await Rows(c, t, "SELECT x.ExamAttemptId AS id,x.ExamId AS examId,e.Title AS title,x.Status AS status,x.StartedAtUtc AS startedAt,x.DeadlineAtUtc AS deadline,x.Revision AS revision,e.ResultsReleasedAtUtc AS released,e.Status AS examStatus,e.ClosesAtUtc AS closesAt,e.DurationMinutes AS durationMinutes FROM assessment.ExamAttempt x JOIN assessment.Exam e ON e.ExamId=x.ExamId JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=e.TeachingAssignmentId JOIN people.StudentEnrollment en ON en.EnrollmentId=x.EnrollmentId JOIN people.StudentProfile st ON st.StudentId=en.StudentId WHERE x.SchoolId=@s AND x.ExamAttemptId=@id AND " + (a.Role == "student" ? "EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.PersonId=st.PersonId AND u.UserId=@u)" : a.Role == "teacher" ? Access(a) : "1=0") + ";", ct, Ps(a, school, today, id));
        if (rows.Count == 0)
            throw new OperationProblem(404, "المحاولة غير متاحة.");
        var row = rows[0];
        if (row["deadline"] is null)
        {
            var deadline = ((DateTime)row["startedAt"]!).AddMinutes(Convert.ToInt32(row["durationMinutes"]));
            row["deadline"] = deadline < (DateTime)row["closesAt"]! ? deadline : row["closesAt"];
        }
        return row;
    }
    public async Task<object> Start(AccountSession a, Guid school, Guid exam, AttemptInput x, CancellationToken ct)
    {
        if (a.Role != "student" || x.Id == Guid.Empty)
            throw new OperationProblem(403, "بدء الاختبار للطالب المسجل فقط.");
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, Permission(a), ct);
        await Lock(c, t, school, exam, ct);
        var e = await Find(c, t, a, school, exam, scope.Today, ct);
        var now = DateTime.UtcNow;
        if ((string)e["status"]! != "published" || now < (DateTime)e["opensAt"]! || now >= (DateTime)e["closesAt"]!)
            throw new OperationProblem(409, "الاختبار غير متاح حاليًا أو انتهى موعده.");
        var enrollments = await Rows(c, t, "SELECT en.EnrollmentId AS id,st.StudentId AS studentId FROM people.StudentEnrollment en JOIN people.StudentProfile st ON st.StudentId=en.StudentId JOIN security.UserAccount u ON u.PersonId=st.PersonId WHERE en.SchoolId=@s AND en.ClassSectionId=@class AND en.Status='active' AND st.Status='active' AND @today BETWEEN en.StartDate AND COALESCE(en.EndDate,'99991231') AND u.UserId=@u;", ct, Ps(a, school, scope.Today).Append(("@class", SqlDbType.UniqueIdentifier, e["classId"])).ToArray());
        if (enrollments.Count != 1)
            throw new OperationProblem(404, "لا يوجد تسجيل فعال فريد للطالب في شعبة الاختبار.");
        var prior = await Rows(c, t, "SELECT x.ExamAttemptId AS id,x.AttemptNo AS attemptNo,x.Status AS status,x.DeadlineAtUtc AS deadline FROM assessment.ExamAttempt x JOIN people.StudentEnrollment en ON en.EnrollmentId=x.EnrollmentId WHERE x.SchoolId=@s AND x.ExamId=@id AND en.StudentId=@student ORDER BY x.AttemptNo DESC;", ct, Ps(a, school, scope.Today, exam).Append(("@student", SqlDbType.UniqueIdentifier, enrollments[0]["studentId"])).ToArray());
        var replay = prior.FirstOrDefault(r => (Guid)r["id"]! == x.Id);
        if (replay is not null)
        {
            await t.CommitAsync(ct);
            return new
            {
                id = x.Id
            };
        }
        var active = prior.FirstOrDefault(r => (string)r["status"]! == "in_progress");
        if (active is not null)
        {
            if (active["deadline"] is DateTime d && d <= now)
                await Finalize(c, t, school, (Guid)active["id"]!, ct);
            else
            {
                await t.CommitAsync(ct);
                return new
                {
                    id = active["id"]
                };
            }
        }
        if (prior.Count >= Convert.ToInt32(e["maximumAttempts"]))
            throw new OperationProblem(409, "استنفدت عدد المحاولات المتاح.");
        var end = now.AddMinutes(Convert.ToInt32(e["durationMinutes"]));
        if (end > (DateTime)e["closesAt"]!)
            end = (DateTime)e["closesAt"]!;
        var attemptNo = prior.Count == 0 ? 1 : prior.Max(r => Convert.ToInt32(r["attemptNo"])) + 1;
        await Exec(c, t, "INSERT assessment.ExamAttempt(ExamAttemptId,SchoolId,ExamId,EnrollmentId,AttemptNo,StartedAtUtc,DeadlineAtUtc)VALUES(@attempt,@s,@id,@enrollment,@number,@now,@deadline);", ct, Ps(a, school, scope.Today, exam).Concat(new (string, SqlDbType, object?)[] { ("@attempt", SqlDbType.UniqueIdentifier, x.Id), ("@enrollment", SqlDbType.UniqueIdentifier, enrollments[0]["id"]), ("@number", SqlDbType.SmallInt, attemptNo), ("@now", SqlDbType.DateTime2, now), ("@deadline", SqlDbType.DateTime2, end) }).ToArray());
        await Audit(c, t, a, school, scope.Org, "exam.attempt.started", "assessment.ExamAttempt", x.Id, new
        {
            exam,
            attemptNo
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id = x.Id
        };
    }
    public async Task<object> Attempt(AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, Permission(a), ct);
        var attempt = await AttemptRow(c, t, a, school, id, scope.Today, ct);
        var reveal = a.Role == "teacher" || attempt["released"] is not null && (string)attempt["status"]! == "graded";
        var rows = await ResponseRows(c, t, school, id, ct);
        // The attempt ID is generated once and persisted; reloads preserve each student's order.
        rows=rows.OrderBy(r=>Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
            System.Text.Encoding.UTF8.GetBytes(id.ToString("N")+":"+r["questionId"]))),StringComparer.Ordinal).ToList();
        foreach (var r in rows)
        {
            r["answer"] = r["answer"] is string raw ? JsonSerializer.Deserialize<JsonElement>(raw).GetProperty("value") : null;
            r["options"] = await Rows(c, t, "SELECT Code AS code,OptionText AS text FROM assessment.QuestionOption WHERE SchoolId=@s AND QuestionId=@q ORDER BY SortOrder;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@q", SqlDbType.UniqueIdentifier, r["sourceQuestionId"]));
            r.Remove("sourceQuestionId");
            if (!reveal)
            {
                r.Remove("answerKey");
                r.Remove("score");
                r.Remove("feedback");
            }
            else
                r["answerKey"] = JsonSerializer.Deserialize<JsonElement>((string)r["answerKey"]!);
        }
        await t.CommitAsync(ct);
        return new
        {
            attempt,
            questions = rows,
            resultsVisible = reveal,
            serverNow = DateTime.UtcNow
        };
    }
}
