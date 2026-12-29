using System.Data;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Assessment;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ExamLine(Guid QuestionId, decimal MaximumScore);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ExamInput(Guid Id, Guid AssignmentId, string Title, DateTimeOffset OpensAt, DateTimeOffset ClosesAt, int DurationMinutes, int MaximumAttempts, List<ExamLine> Questions, string? Revision, string ExamKind = "quiz");
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ExamDecision(string Action, string Revision, string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AttemptInput(Guid Id);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AnswerInput(Guid ExamQuestionId, JsonElement Answer);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AnswerSet(string Revision, bool Submit, List<AnswerInput> Answers);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ScoreInput(Guid ExamResponseId, decimal Score, string? Feedback);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record GradingInput(string Revision, List<ScoreInput> Scores, string Note);

public sealed partial class ExamService(SqlAccountStore accounts)
{
    private static async Task<List<Dictionary<string, object?>>> Rows(SqlConnection c, SqlTransaction? t, string sql, CancellationToken ct, params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        var list = new List<Dictionary<string, object?>>();
        while (await rd.ReadAsync(ct))
        {
            var row = Row(rd);
            foreach (var key in row.Keys.ToArray())
            if (row[key] is DateTime d)
                row[key] = DateTime.SpecifyKind(d, DateTimeKind.Utc);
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
    private const string Join = " FROM assessment.Exam e JOIN academic.TeachingAssignment ta ON ta.SchoolId=e.SchoolId AND ta.TeachingAssignmentId=e.TeachingAssignmentId JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId ";
    private const string Columns = "e.ExamId AS id,e.TeachingAssignmentId AS assignmentId,e.Title AS title,e.ExamKind AS examKind,e.OpensAtUtc AS opensAt,e.ClosesAtUtc AS closesAt,e.DurationMinutes AS durationMinutes,e.MaximumAttempts AS maximumAttempts,e.Status AS status,e.ReviewStatus AS reviewStatus,e.ReviewCycle AS reviewCycle,e.ResultsReleasedAtUtc AS resultsReleasedAt,e.Revision AS revision,su.Name AS subjectName,cl.Name AS className,ta.EmployeeId AS employeeId,ta.SubjectId AS subjectId,ta.ClassSectionId AS classId";
    // The signed-in student's own place in each exam. The score is the latest graded attempt, as the gradebook import
    // reads it, and stays hidden until the teacher releases the results.
    private const string OwnColumns = ",mine.AttemptCount AS attemptCount,running.ActiveAttemptId AS activeAttemptId,latest.Status AS attemptStatus,result.Score AS score,(SELECT SUM(eq.MaximumScore) FROM assessment.ExamQuestion eq WHERE eq.SchoolId=e.SchoolId AND eq.ExamId=e.ExamId) AS maximumScore,own.Phase AS phase";
    private const string OwnAttempts = " FROM assessment.ExamAttempt x JOIN people.StudentEnrollment oe ON oe.EnrollmentId=x.EnrollmentId JOIN people.StudentProfile op ON op.StudentId=oe.StudentId JOIN security.UserAccount ou ON ou.PersonId=op.PersonId AND ou.UserId=@u WHERE x.SchoolId=e.SchoolId AND x.ExamId=e.ExamId";
    private const string OwnJoin =
        " OUTER APPLY(SELECT COUNT(*) AS AttemptCount" + OwnAttempts + ") mine" +
        " OUTER APPLY(SELECT TOP(1) x.ExamAttemptId AS ActiveAttemptId" + OwnAttempts + " AND x.Status='in_progress' AND COALESCE(x.DeadlineAtUtc,DATEADD(minute,e.DurationMinutes,x.StartedAtUtc))>SYSUTCDATETIME() ORDER BY x.AttemptNo DESC) running" +
        " OUTER APPLY(SELECT TOP(1) x.Status" + OwnAttempts + " AND x.Status<>'void' ORDER BY x.AttemptNo DESC) latest" +
        " OUTER APPLY(SELECT TOP(1) (SELECT SUM(res.Score) FROM assessment.ExamResponse res WHERE res.SchoolId=x.SchoolId AND res.ExamAttemptId=x.ExamAttemptId) AS Score" + OwnAttempts + " AND x.Status='graded' AND e.ResultsReleasedAtUtc IS NOT NULL ORDER BY x.AttemptNo DESC) result" +
        " CROSS APPLY(SELECT CASE WHEN e.Status<>'published' OR e.ClosesAtUtc<=SYSUTCDATETIME() THEN 'done' WHEN running.ActiveAttemptId IS NOT NULL THEN 'active' WHEN e.OpensAtUtc>SYSUTCDATETIME() THEN 'upcoming' WHEN mine.AttemptCount<e.MaximumAttempts THEN 'open' ELSE 'done' END AS Phase) own ";
    private const string OwnOrder = "CASE own.Phase WHEN 'active' THEN 0 WHEN 'open' THEN 1 WHEN 'upcoming' THEN 2 ELSE 3 END,CASE own.Phase WHEN 'upcoming' THEN e.OpensAtUtc WHEN 'done' THEN NULL ELSE e.ClosesAtUtc END,";
    private static string Access(AccountSession a) => a.Role switch
    {
        "teacher" => "EXISTS(SELECT 1 FROM people.EmployeeProfile em JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE em.EmployeeId=ta.EmployeeId AND em.SchoolId=ta.SchoolId AND u.UserId=@u)",
        "supervisor" => "e.ReviewStatus<>'draft' AND security.CanSupervise(@u,@s,ta.EmployeeId,ta.SubjectId,@today)=1",
        "student" => "e.Status IN('published','closed','archived') AND EXISTS(SELECT 1 FROM people.StudentEnrollment en JOIN people.StudentProfile st ON st.StudentId=en.StudentId JOIN security.UserAccount u ON u.PersonId=st.PersonId WHERE en.SchoolId=e.SchoolId AND en.ClassSectionId=ta.ClassSectionId AND en.SchoolYearId=ta.SchoolYearId AND en.Status<>'cancelled' AND u.UserId=@u AND COALESCE(e.OpensOnSchoolDate,CONVERT(date,e.OpensAtUtc)) BETWEEN en.StartDate AND COALESCE(en.EndDate,'99991231'))",
        _ => "1=0"
    };
    private static string Permission(AccountSession a) => a.Role switch { "teacher" => "exams.manage", "supervisor" => "exams.review", "student" => "exams.take", _ => throw new OperationProblem(403, "الاختبارات غير متاحة لهذا الدور.") };
    private static async Task<Dictionary<string, object?>> Find(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, Guid id, DateOnly today, CancellationToken ct)
    {
        var rows = await Rows(c, t, "SELECT " + Columns + Join + " WHERE e.SchoolId=@s AND e.ExamId=@id AND " + Access(a) + ";", ct, Ps(a, school, today, id));
        if (rows.Count == 0)
            throw new OperationProblem(404, "الاختبار غير متاح.");
        return rows[0];
    }
    private static async Task Lock(SqlConnection c, SqlTransaction t, Guid school, Guid id, CancellationToken ct) => await Exec(c, t, "DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=@key,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;IF @r<0 THROW 52603,'Exam busy.',1;", ct, ("@key", SqlDbType.NVarChar, "Awn.Exam:" + school + ":" + id));
    public async Task<object> List(AccountSession a, Guid school, int offset, int limit, CancellationToken ct)
    {
        School(a, school);
        Paging(offset, limit);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, Permission(a), ct);
        var sql = Join + " WHERE e.SchoolId=@s AND " + Access(a);
        var ps = Ps(a, school, scope.Today).Concat(new (string, SqlDbType, object?)[] { ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) }).ToArray();
        var count = await Rows(c, null, "SELECT COUNT(*) AS total" + sql, ct, ps);
        var own = a.Role == "student";
        var rows = await Rows(c, null, "SELECT " + Columns + (own ? OwnColumns + Join + OwnJoin + " WHERE e.SchoolId=@s AND " + Access(a) : sql) + " ORDER BY " + (own ? OwnOrder : "") + "e.OpensAtUtc DESC,e.ExamId OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ct, ps);
        return new
        {
            records = rows,
            total = count[0]["total"],
            offset,
            limit,
            serverNow = DateTime.UtcNow
        };
    }
    public async Task<object> Assignments(AccountSession a, Guid school, CancellationToken ct)
    {
        if (a.Role != "teacher")
            throw new OperationProblem(403, "إنشاء الاختبار للمعلم فقط.");
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, school, Permission(a), ct);
        var rows = await Rows(c, null, "SELECT ta.TeachingAssignmentId AS id,ta.SubjectId AS subjectId,CONCAT(su.Name,N' / ',cl.Name,N' / ',term.Name) AS name FROM academic.TeachingAssignment ta JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId WHERE ta.SchoolId=@s AND u.UserId=@u AND ta.Status='active' AND em.EmploymentStatus IN('active','on_leave') AND term.Status IN('active','planned') AND y.Status IN('active','planned') ORDER BY name,ta.TeachingAssignmentId;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id));
        return new
        {
            records = rows
        };
    }
    public async Task<object> Get(AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, Permission(a), ct);
        var exam = await Find(c, null, a, school, id, scope.Today, ct);
        if (a.Role == "student")
            return new
            {
                exam = (await Rows(c, null, "SELECT " + Columns + OwnColumns + Join + OwnJoin + " WHERE e.SchoolId=@s AND e.ExamId=@id AND " + Access(a) + ";", ct, Ps(a, school, scope.Today, id)))[0],
                serverNow = DateTime.UtcNow,
                attempts = await Rows(c, null, "SELECT x.ExamAttemptId AS id,x.AttemptNo AS attemptNo,x.Status AS status,x.StartedAtUtc AS startedAt,x.DeadlineAtUtc AS deadline,x.Revision AS revision FROM assessment.ExamAttempt x JOIN people.StudentEnrollment en ON en.EnrollmentId=x.EnrollmentId JOIN people.StudentProfile st ON st.StudentId=en.StudentId JOIN security.UserAccount u ON u.PersonId=st.PersonId WHERE x.SchoolId=@s AND x.ExamId=@id AND u.UserId=@u ORDER BY x.AttemptNo;", ct, Ps(a, school, scope.Today, id))
            };
        var questions = await Rows(c, null, "SELECT eq.ExamQuestionId AS id,eq.QuestionId AS questionId,eq.MaximumScore AS maximumScore,eq.SortOrder AS sortOrder,q.Prompt AS prompt,q.QuestionType AS type,q.VersionNo AS version FROM assessment.ExamQuestion eq JOIN assessment.Question q ON q.QuestionId=eq.QuestionId WHERE eq.SchoolId=@s AND eq.ExamId=@id ORDER BY eq.SortOrder;", ct, Ps(a, school, scope.Today, id));
        var reviews = await Rows(c, null, "SELECT ReviewCycle AS cycle,Decision AS decision,Comments AS comments,ReviewedAtUtc AS reviewedAt FROM assessment.ExamReview WHERE SchoolId=@s AND ExamId=@id ORDER BY ReviewCycle;", ct, Ps(a, school, scope.Today, id));
        var attempts = await Rows(c, null, "SELECT x.ExamAttemptId AS id,x.AttemptNo AS attemptNo,x.Status AS status,x.StartedAtUtc AS startedAt,x.DeadlineAtUtc AS deadline,x.Revision AS revision,CONCAT(p.GivenName,N' ',p.FamilyName) AS studentName FROM assessment.ExamAttempt x JOIN people.StudentEnrollment en ON en.EnrollmentId=x.EnrollmentId JOIN people.StudentProfile st ON st.StudentId=en.StudentId JOIN people.Person p ON p.PersonId=st.PersonId WHERE x.SchoolId=@s AND x.ExamId=@id ORDER BY studentName,x.AttemptNo;", ct, Ps(a, school, scope.Today, id));
        return new
        {
            exam,
            questions,
            reviews,
            attempts
        };
    }
    public async Task<object> Save(AccountSession a, Guid school, Guid? existing, ExamInput x, CancellationToken ct)
    {
        if (a.Role != "teacher")
            throw new OperationProblem(403, "إعداد الاختبار للمعلم فقط.");
        School(a, school);
        Text(x.Title, 200, "عنوان الاختبار");
        if (x.ExamKind is not ("quiz" or "month1" or "month2" or "final_exam") || x.Id == Guid.Empty || existing is not null && existing != x.Id || x.AssignmentId == Guid.Empty || x.OpensAt >= x.ClosesAt || x.DurationMinutes is < 1 or > 1440 || x.MaximumAttempts is < 1 or > 20 || x.Questions is null || x.Questions.Count is < 1 or > 200 || x.Questions.Any(q => q is null || q.QuestionId == Guid.Empty || q.MaximumScore <= 0 || q.MaximumScore > 10000 || decimal.Round(q.MaximumScore, 4) != q.MaximumScore) || x.Questions.Select(q => q.QuestionId).Distinct().Count() != x.Questions.Count)
            throw new OperationProblem(400, "تحقق من توقيت الاختبار ومدته ومحاولاته وأسئلته وعلاماتها.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, Permission(a), ct);
        await Lock(c, t, school, x.Id, ct);
        var assignment = await Rows(c, t, "SELECT ta.SubjectId AS subjectId,term.StartDate AS startDate,term.EndDate AS endDate,sc.TimeZoneId AS zone FROM academic.TeachingAssignment ta JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId JOIN core.School sc ON sc.SchoolId=ta.SchoolId WHERE ta.SchoolId=@s AND ta.TeachingAssignmentId=@id AND y.Status IN('active','planned') AND ta.Status='active' AND term.Status IN('active','planned') AND em.EmploymentStatus IN('active','on_leave') AND u.UserId=@u;", ct, Ps(a, school, scope.Today, x.AssignmentId));
        if (assignment.Count == 0)
            throw new OperationProblem(404, "إسناد التدريس غير متاح.");
        var zone = TimeZoneInfo.FindSystemTimeZoneById((string)assignment[0]["zone"]!);
        var localStart = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(x.OpensAt, zone).DateTime);
        var localEnd = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(x.ClosesAt.AddTicks(-1), zone).DateTime);
        if (localStart < (DateOnly)assignment[0]["startDate"]! || localEnd > (DateOnly)assignment[0]["endDate"]!)
            throw new OperationProblem(400, "موعد الاختبار يجب أن يقع ضمن الفصل الدراسي بتوقيت المدرسة.");
        if (existing is not null)
        {
            var row = await Find(c, t, a, school, x.Id, scope.Today, ct);
            Revision((string)row["revision"]!, x.Revision);
            if ((string)row["status"]! != "draft" || (string)row["reviewStatus"]! is "submitted" or "approved")
                throw new OperationProblem(409, "الاختبار قيد المراجعة أو معتمد أو منشور؛ لا يمكن تحريره.");
            await Exec(c, t, "DELETE assessment.ExamQuestion WHERE SchoolId=@s AND ExamId=@id;UPDATE assessment.Exam SET TeachingAssignmentId=@assignment,Title=@title,ExamKind=@kind,OpensAtUtc=@open,ClosesAtUtc=@close,OpensOnSchoolDate=@localDate,DurationMinutes=@duration,MaximumAttempts=@maximum,ReviewStatus='draft' WHERE SchoolId=@s AND ExamId=@id;", ct, ExamPs(a, school, x, localStart));
        }
        else
            await Exec(c, t, "INSERT assessment.Exam(ExamId,SchoolId,TeachingAssignmentId,Title,OpensAtUtc,ClosesAtUtc,DurationMinutes,MaximumAttempts,OpensOnSchoolDate,ExamKind)VALUES(@id,@s,@assignment,@title,@open,@close,@duration,@maximum,@localDate,@kind);", ct, ExamPs(a, school, x, localStart));
        for (var i = 0; i < x.Questions.Count; i++)
        {
            var line = x.Questions[i];
            var q = await Rows(c, t, "SELECT QuestionId AS id FROM assessment.Question WHERE SchoolId=@s AND QuestionId=@id AND SubjectId=@subject AND CreatedByUserId=@u;", ct, Ps(a, school, scope.Today, line.QuestionId).Append(("@subject", SqlDbType.UniqueIdentifier, assignment[0]["subjectId"])).ToArray());
            if (q.Count == 0)
                throw new OperationProblem(404, "أحد الأسئلة لا يخص المعلم أو مادة الاختبار.");
            await Exec(c, t, "INSERT assessment.ExamQuestion(SchoolId,ExamId,QuestionId,MaximumScore,SortOrder)VALUES(@s,@id,@question,@score,@sort);", ct, Ps(a, school, scope.Today, x.Id).Concat(new (string, SqlDbType, object?)[] { ("@question", SqlDbType.UniqueIdentifier, line.QuestionId), ("@score", SqlDbType.Decimal, line.MaximumScore), ("@sort", SqlDbType.SmallInt, i) }).ToArray());
        }
        await Audit(c, t, a, school, scope.Org, "exam.saved", "assessment.Exam", x.Id, new
        {
            title = x.Title,
            questions = x.Questions
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id = x.Id
        };
    }
    private static (string, SqlDbType, object?)[] ExamPs(AccountSession a, Guid school, ExamInput x, DateOnly localStart) => [("@kind", SqlDbType.VarChar, x.ExamKind), ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, x.Id), ("@assignment", SqlDbType.UniqueIdentifier, x.AssignmentId), ("@title", SqlDbType.NVarChar, x.Title.Trim()), ("@open", SqlDbType.DateTime2, x.OpensAt.UtcDateTime), ("@close", SqlDbType.DateTime2, x.ClosesAt.UtcDateTime), ("@duration", SqlDbType.SmallInt, x.DurationMinutes), ("@maximum", SqlDbType.SmallInt, x.MaximumAttempts), ("@localDate", SqlDbType.Date, localStart.ToDateTime(TimeOnly.MinValue))];
}
