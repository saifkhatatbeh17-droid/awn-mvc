using System.Data;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Assessment;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record QuestionOptionInput(string Code, string Text);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record QuestionInput(Guid Id, Guid SubjectId, Guid? SourceId, string? Revision, string Prompt, string Type, int BloomLevel, List<QuestionOptionInput> Options, List<string> CorrectCodes, decimal? NumericValue, decimal? Tolerance, string? MarkingNotes);

public sealed class QuestionBankService(SqlAccountStore accounts)
{
    private static string AuthorScope(AccountSession a) => a.Role == "teacher" ? "q.CreatedByUserId=@u" : "EXISTS(SELECT 1 FROM people.EmployeeProfile em JOIN security.UserAccount author ON author.PersonId=em.PersonId WHERE author.UserId=q.CreatedByUserId AND em.SchoolId=q.SchoolId AND security.CanSupervise(@u,@s,em.EmployeeId,q.SubjectId,@today)=1)";
    private static async Task<List<Dictionary<string, object?>>> Rows(SqlConnection c, SqlTransaction? t, string sql, CancellationToken ct, params (string, SqlDbType, object?)[] p)
    {
        await using var cmd = Command(c, t, sql, p);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        var rows = new List<Dictionary<string, object?>>();
        while (await rd.ReadAsync(ct))
            rows.Add(Row(rd));
        return rows;
    }
    private static void Role(AccountSession a)
    {
        if (a.Role is not ("teacher" or "supervisor"))
            throw new OperationProblem(403, "بنك الأسئلة متاح للمعلم والمشرف المسند فقط.");
    }
    public async Task<object> List(AccountSession a, Guid school, string? search, Guid? subjectId, int offset, int limit, CancellationToken ct)
    {
        Role(a);
        School(a, school);
        Paging(offset, limit);
        if (search?.Length > 100)
            throw new OperationProblem(400, "نص البحث طويل.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "questions.read", ct);
        var from = " FROM assessment.Question q JOIN academic.Subject su ON su.SubjectId=q.SubjectId WHERE q.SchoolId=@s AND " + AuthorScope(a) + " AND(@subject IS NULL OR q.SubjectId=@subject) AND(@q=N'' OR CHARINDEX(@q,q.Prompt)>0 OR CHARINDEX(@q,su.Name)>0)";
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@q", SqlDbType.NVarChar, search?.Trim() ?? ""), ("@subject", SqlDbType.UniqueIdentifier, subjectId), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        var count = await Rows(c, null, "SELECT COUNT(*) AS total" + from, ct, ps);
        var records = await Rows(c, null, "SELECT q.QuestionId AS id,q.SubjectId AS subjectId,su.Name AS subjectName,q.Code AS code,q.VersionNo AS version,q.Prompt AS prompt,q.QuestionType AS type,q.BloomLevel AS bloomLevel,q.Revision AS revision" + from + " ORDER BY q.CreatedAtUtc DESC,q.QuestionId OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ct, ps);
        return new
        {
            records,
            total = count[0]["total"],
            offset,
            limit,
            canManage = a.Role == "teacher"
        };
    }
    public async Task<object> Get(AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        Role(a);
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "questions.read", ct);
        var rows = await Rows(c, null, "SELECT q.QuestionId AS id,q.SubjectId AS subjectId,q.Code AS code,q.VersionNo AS version,q.Prompt AS prompt,q.QuestionType AS type,q.BloomLevel AS bloomLevel,q.AnswerKeyJson AS answerKey,q.Revision AS revision FROM assessment.Question q WHERE q.SchoolId=@s AND q.QuestionId=@id AND " + AuthorScope(a) + ";", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@id", SqlDbType.UniqueIdentifier, id), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)));
        if (rows.Count == 0)
            throw new OperationProblem(404, "السؤال غير متاح.");
        var row = rows[0];
        row["answerKey"] = JsonSerializer.Deserialize<JsonElement>((string)row["answerKey"]!);
        var options = await Rows(c, null, "SELECT Code AS code,OptionText AS text FROM assessment.QuestionOption WHERE SchoolId=@s AND QuestionId=@id ORDER BY SortOrder;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        return new
        {
            question = row,
            options
        };
    }
    public async Task<object> Subjects(AccountSession a, Guid school, CancellationToken ct)
    {
        if (a.Role != "teacher")
            throw new OperationProblem(403, "إنشاء السؤال للمعلم المسند فقط.");
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, school, "questions.manage", ct);
        var records = await Rows(c, null, "SELECT DISTINCT su.SubjectId AS id,su.Name AS name FROM academic.TeachingAssignment ta JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId JOIN core.AcademicTerm t ON t.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId WHERE ta.SchoolId=@s AND u.UserId=@u AND ta.Status='active' AND em.EmploymentStatus IN('active','on_leave') AND t.Status IN('planned','active') AND y.Status IN('planned','active') AND su.Status='active' ORDER BY su.Name;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id));
        return new
        {
            records
        };
    }
    private static void Validate(QuestionInput x)
    {
        if (x.Id == Guid.Empty || x.SubjectId == Guid.Empty || x.Type is not ("single_choice" or "multiple_choice" or "text" or "numeric") || x.BloomLevel is < 1 or > 6)
            throw new OperationProblem(400, "تحقق من نوع السؤال ومستواه ومادته.");
        Text(x.Prompt, 10000, "نص السؤال");
        if (x.Options is null || x.CorrectCodes is null || x.Options.Count > 20 || x.Options.Any(o => o is null) || x.CorrectCodes.Any(s => s is null) || x.MarkingNotes?.Length > 2000)
            throw new OperationProblem(400, "خيارات السؤال أو إرشادات التصحيح غير صالحة.");
        if (x.Options.Select(o => o.Code).Distinct(StringComparer.Ordinal).Count() != x.Options.Count || x.CorrectCodes.Distinct(StringComparer.Ordinal).Count() != x.CorrectCodes.Count)
            throw new OperationProblem(400, "لا تكرر رموز الخيارات أو الإجابات.");
        foreach (var o in x.Options)
        {
            Text(o.Code, 30, "رمز الخيار");
            Text(o.Text, 2000, "نص الخيار");
            if (o.Code.Trim() != o.Code)
                throw new OperationProblem(400, "رمز الخيار لا يقبل فراغات طرفية.");
        }
        if (x.Type is "single_choice" or "multiple_choice")
        {
            if (x.Options.Count < 2 || x.CorrectCodes.Count < 1 || x.Type == "single_choice" && x.CorrectCodes.Count != 1 || x.CorrectCodes.Any(code => !x.Options.Any(o => o.Code == code)) || x.NumericValue is not null || x.Tolerance is not null)
                throw new OperationProblem(400, "حدد الخيارات والإجابة الصحيحة بصورة متسقة.");
        }
        else if (x.Options.Count != 0 || x.CorrectCodes.Count != 0)
            throw new OperationProblem(400, "السؤال النصي أو الرقمي لا يقبل خيارات.");
        if (x.Type == "numeric" && (x.NumericValue is null || x.NumericValue is < -1000000000m or > 1000000000m || x.Tolerance is null || x.Tolerance < 0 || x.Tolerance > 1000000000m) || x.Type != "numeric" && (x.NumericValue is not null || x.Tolerance is not null))
            throw new OperationProblem(400, "حدد الإجابة الرقمية وهامش السماح غير السالب للأسئلة الرقمية فقط.");
    }
    public async Task<object> CreateVersion(AccountSession a, Guid school, QuestionInput x, CancellationToken ct)
    {
        if (a.Role != "teacher")
            throw new OperationProblem(403, "إنشاء الأسئلة للمعلم فقط.");
        School(a, school);
        Validate(x);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "questions.manage", ct);
        await using (var assignment = Command(c, t, "SELECT COUNT(*) FROM academic.TeachingAssignment ta JOIN people.EmployeeProfile em ON em.EmployeeId=ta.EmployeeId JOIN security.UserAccount u ON u.PersonId=em.PersonId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId WHERE ta.SchoolId=@s AND ta.SubjectId=@subject AND ta.Status='active' AND em.EmploymentStatus IN('active','on_leave') AND term.Status IN('active','planned') AND y.Status IN('active','planned') AND u.UserId=@u;", ("@s", SqlDbType.UniqueIdentifier, school), ("@subject", SqlDbType.UniqueIdentifier, x.SubjectId), ("@u", SqlDbType.UniqueIdentifier, a.Id)))
        if (Convert.ToInt32(await assignment.ExecuteScalarAsync(ct)) == 0)
            throw new OperationProblem(404, "المادة غير مسندة إليك ضمن سنة وفصل متاحين.");
        var code = "Q-" + x.Id.ToString("N");
        var version = 1;
        if (x.SourceId is Guid source)
        {
            var parents = await Rows(c, t, "SELECT q.Code AS code,q.VersionNo AS version,q.Revision AS revision FROM assessment.Question q WITH(UPDLOCK,HOLDLOCK) WHERE q.SchoolId=@s AND q.QuestionId=@id AND q.CreatedByUserId=@u AND q.SubjectId=@subject;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, source), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@subject", SqlDbType.UniqueIdentifier, x.SubjectId));
            if (parents.Count == 0)
                throw new OperationProblem(404, "نسخة السؤال الأصلية غير متاحة.");
            Revision((string)parents[0]["revision"]!, x.Revision);
            code = (string)parents[0]["code"]!;
            var latest = await Rows(c, t, "SELECT TOP(1) QuestionId AS id,VersionNo AS version FROM assessment.Question WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND Code=@code ORDER BY VersionNo DESC;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@code", SqlDbType.NVarChar, code));
            if ((Guid)latest[0]["id"]! != source)
                throw new OperationProblem(409, "صدرت نسخة أحدث؛ افتحها قبل إنشاء نسخة أخرى.");
            version = Convert.ToInt32(latest[0]["version"]) + 1;
        }
        var key = JsonSerializer.Serialize(new
        {
            correctCodes = x.CorrectCodes,
            numericValue = x.NumericValue,
            tolerance = x.Tolerance,
            markingNotes = x.MarkingNotes
        });
        await using (var cmd = Command(c, t, "INSERT assessment.Question(QuestionId,SchoolId,SubjectId,Code,VersionNo,Prompt,QuestionType,BloomLevel,AnswerKeyJson,CreatedByUserId)VALUES(@id,@s,@subject,@code,@version,@prompt,@type,@bloom,@key,@u);", ("@id", SqlDbType.UniqueIdentifier, x.Id), ("@s", SqlDbType.UniqueIdentifier, school), ("@subject", SqlDbType.UniqueIdentifier, x.SubjectId), ("@code", SqlDbType.NVarChar, code), ("@version", SqlDbType.Int, version), ("@prompt", SqlDbType.NVarChar, x.Prompt.Trim()), ("@type", SqlDbType.VarChar, x.Type), ("@bloom", SqlDbType.TinyInt, x.BloomLevel), ("@key", SqlDbType.NVarChar, key), ("@u", SqlDbType.UniqueIdentifier, a.Id)))
            await cmd.ExecuteNonQueryAsync(ct);
        for (var i = 0; i < x.Options.Count; i++)
        {
            var o = x.Options[i];
            await using var cmd = Command(c, t, "INSERT assessment.QuestionOption(SchoolId,QuestionId,Code,OptionText,SortOrder)VALUES(@s,@id,@code,@text,@sort);", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, x.Id), ("@code", SqlDbType.NVarChar, o.Code), ("@text", SqlDbType.NVarChar, o.Text.Trim()), ("@sort", SqlDbType.SmallInt, i));
            await cmd.ExecuteNonQueryAsync(ct);
        }
        await Audit(c, t, a, school, scope.Org, "questions.version.created", "assessment.Question", x.Id, new
        {
            code,
            version,
            sourceId = x.SourceId
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id = x.Id,
            version
        };
    }
}
