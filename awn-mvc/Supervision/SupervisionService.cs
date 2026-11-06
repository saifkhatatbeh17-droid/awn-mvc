using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Supervision;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CriterionInput([Required, StringLength(50)] string Code, [Required, StringLength(1000)] string Description, decimal MaximumScore);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RubricInput([Required, StringLength(50)] string Code, [Required, StringLength(200)] string Title, [Required, MinLength(1), MaxLength(100)] List<CriterionInput> Criteria, [Required, StringLength(500)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record VisitInput(Guid RubricId, Guid EmployeeId, DateTimeOffset ScheduledAt, [Required, StringLength(500)] string Note, [Range(1, 240)] int DurationMinutes = 45);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RatingInput(Guid CriterionId, decimal Score, [StringLength(2000)] string? Comment);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record VisitDecisionInput([Required] string Action, [Required] string Revision, [Required, StringLength(3000)] string Recommendations, [Required, MaxLength(100)] List<RatingInput> Ratings);
public sealed partial class SupervisionService(SqlAccountStore accounts)
{
    private static string Stamp(Dictionary<string, object?> r) => Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(r))));
    private static async Task<Dictionary<string, object?>> Find(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, Guid id, DateOnly today, CancellationToken ct)
    {
        var own = a.Role == "teacher" ? " AND EXISTS(SELECT 1 FROM security.UserAccount u JOIN people.EmployeeProfile e ON e.PersonId=u.PersonId WHERE u.UserId=@u AND e.EmployeeId=v.EmployeeId)" : a.Role == "supervisor" ? " AND v.SupervisorUserId=@u AND security.CanSupervise(@u,@s,v.EmployeeId,NULL,@today)=1" : "";
        await using var cmd = Command(c, t, "SELECT v.SupervisoryVisitId AS id,v.RubricId AS rubricId,v.EmployeeId AS employeeId,v.SupervisorUserId AS supervisorId,v.ScheduledAtUtc AS scheduledAt,v.DurationMinutes AS durationMinutes,v.CompletedAtUtc AS completedAt,v.Status AS status,v.Recommendations AS recommendations,v.SupersedesVisitId AS supersedesId,v.RowVersion AS rowVersion FROM learning.SupervisoryVisit v " + (t is not null ? "WITH(UPDLOCK,HOLDLOCK) " : "") + "WHERE v.SchoolId=@s AND v.SupervisoryVisitId=@id" + own + ";", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@today", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue)));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        if (!await r.ReadAsync(ct))
            throw new OperationProblem(404, "الزيارة غير متاحة لهذا الحساب.");
        var row = Row(r);
        row["revision"] = Stamp(row);
        return row;
    }
    public async Task<object> RubricsAsync(AccountSession a, Guid? requested, CancellationToken ct)
    {
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "supervision.read", ct);
        var records = new List<object>();
        await using var cmd = Command(c, null, "SELECT RubricId AS id,Code AS code,VersionNo AS version,Title AS title,Status AS status FROM learning.Rubric WHERE SchoolId=@s ORDER BY Code,VersionNo DESC;", ("@s", SqlDbType.UniqueIdentifier, school));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
            records.Add(Row(r));
        return new
        {
            records
        };
    }
    public async Task<object> CreateRubricAsync(AccountSession a, Guid? requested, RubricInput x, CancellationToken ct)
    {
        Text(x.Code, 50, "رمز المعيار");
        Text(x.Title, 200, "عنوان المعيار");
        Text(x.Note, 500, "سبب الإنشاء");
        if (x.Criteria is null || x.Criteria.Count is < 1 or > 100 || x.Criteria.Any(r => r.MaximumScore is <= 0 or > 10000 || decimal.Round(r.MaximumScore, 4) != r.MaximumScore) || x.Criteria.Select(r => r.Code.Trim().ToUpperInvariant()).Distinct().Count() != x.Criteria.Count)
            throw new OperationProblem(400, "بنود المعيار أو حدود العلامات غير صالحة.");
        foreach (var row in x.Criteria)
        {
            Text(row.Code, 50, "رمز البند");
            Text(row.Description, 1000, "وصف البند");
        }
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "supervision.manage", ct);
        int version;
        await using (var cmd = Command(c, t, "SELECT COALESCE(MAX(VersionNo),0)+1 FROM learning.Rubric WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND Code=@code;", ("@s", SqlDbType.UniqueIdentifier, school), ("@code", SqlDbType.NVarChar, x.Code.Trim())))
            version = Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
        var id = Guid.NewGuid();
        await using (var cmd = Command(c, t, "INSERT learning.Rubric(RubricId,SchoolId,Code,VersionNo,Title,Status) VALUES(@id,@s,@code,@v,@title,'draft');", ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@code", SqlDbType.NVarChar, x.Code.Trim()), ("@v", SqlDbType.Int, version), ("@title", SqlDbType.NVarChar, x.Title.Trim())))
            await cmd.ExecuteNonQueryAsync(ct);
        var sort = 0;
        foreach (var row in x.Criteria)
        {
            await using var cmd = Command(c, t, "INSERT learning.RubricCriterion(SchoolId,RubricId,Code,Description,MaximumScore,SortOrder) VALUES(@s,@id,@code,@description,@max,@sort);", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@code", SqlDbType.NVarChar, row.Code.Trim()), ("@description", SqlDbType.NVarChar, row.Description.Trim()), ("@max", SqlDbType.Decimal, row.MaximumScore), ("@sort", SqlDbType.SmallInt, sort++));
            await cmd.ExecuteNonQueryAsync(ct);
        }
        await using (var cmd = Command(c, t, "UPDATE learning.Rubric SET Status='approved' WHERE RubricId=@id;", ("@id", SqlDbType.UniqueIdentifier, id)))
            await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, "supervision.rubric.create", "learning.Rubric", id, new
        {
            version,
            x.Note
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id,
            version
        };
    }
    public async Task<object> ListAsync(AccountSession a, Guid? requested, int offset, int limit, CancellationToken ct)
    {
        Paging(offset, limit);
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "supervision.read", ct);
        var own = a.Role == "teacher" ? " AND EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@u AND u.PersonId=e.PersonId)" : a.Role == "supervisor" ? " AND v.SupervisorUserId=@u AND security.CanSupervise(@u,@s,v.EmployeeId,NULL,@today)=1" : "";
        var sql = "FROM learning.SupervisoryVisit v JOIN learning.Rubric r ON r.RubricId=v.RubricId JOIN people.EmployeeProfile e ON e.EmployeeId=v.EmployeeId JOIN people.Person p ON p.PersonId=e.PersonId WHERE v.SchoolId=@s" + own;
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Command(c, null, "SELECT COUNT(*) " + sql, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        var records = new List<object>();
        await using (var cmd = Command(c, null, "SELECT v.SupervisoryVisitId AS id,r.Title AS rubricTitle,r.VersionNo AS rubricVersion,CONCAT(p.GivenName,N' ',p.FamilyName) AS teacherName,v.ScheduledAtUtc AS scheduledAt,v.DurationMinutes AS durationMinutes,v.Status AS status,CONVERT(bit,CASE WHEN EXISTS(SELECT 1 FROM learning.TeacherVisitReceipt receipt WHERE receipt.SchoolId=v.SchoolId AND receipt.SupervisoryVisitId=v.SupervisoryVisitId AND receipt.UserId=@u) THEN 1 ELSE 0 END) AS isRead " + sql + " ORDER BY v.ScheduledAtUtc DESC,v.SupervisoryVisitId OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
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
    public async Task<object> GetAsync(AccountSession a, Guid? requested, Guid id, CancellationToken ct)
    {
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "supervision.read", ct);
        var visit = await Find(c, null, a, school, id, scope.Today, ct);
        var ratings = new List<object>();
        await using (var cmd = Command(c, null, "SELECT rc.RubricCriterionId AS id,rc.Code AS code,rc.Description AS description,rc.MaximumScore AS maximumScore,vr.Score AS score,vr.Comment AS comment FROM learning.RubricCriterion rc LEFT JOIN learning.VisitRating vr ON vr.RubricCriterionId=rc.RubricCriterionId AND vr.SupervisoryVisitId=@id WHERE rc.SchoolId=@s AND rc.RubricId=@rubric ORDER BY rc.SortOrder,rc.Code;", ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@rubric", SqlDbType.UniqueIdentifier, visit["rubricId"])))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                ratings.Add(Row(r));
        if(a.Role=="teacher" && (string)visit["status"]! != "completed") {ratings.Clear();visit["recommendations"]=null;}
        return new
        {
            visit,
            ratings
        };
    }
    public async Task<object> CreateAsync(AccountSession a, Guid? requested, VisitInput x, CancellationToken ct)
    {
        Text(x.Note, 500, "سبب جدولة الزيارة");
        if (x.ScheduledAt.Year is < 1900 or > 2100)
            throw new OperationProblem(400, "تاريخ الزيارة غير صالح.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "supervision.manage", ct);
        if (a.Role == "supervisor")
        {
            await using var access = Command(c, t, "SELECT security.CanSupervise(@u,@s,@e,NULL,@today);", ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@s", SqlDbType.UniqueIdentifier, school), ("@e", SqlDbType.UniqueIdentifier, x.EmployeeId), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)));
            if (!(bool)(await access.ExecuteScalarAsync(ct))!)
                throw new OperationProblem(403, "المعلم خارج نطاق إشرافك الفعال.");
        }
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM learning.Rubric r JOIN people.EmployeeProfile e ON e.SchoolId=r.SchoolId WHERE r.SchoolId=@s AND r.RubricId=@r AND r.Status='approved' AND e.EmployeeId=@e AND e.EmploymentStatus='active';", ("@s", SqlDbType.UniqueIdentifier, school), ("@r", SqlDbType.UniqueIdentifier, x.RubricId), ("@e", SqlDbType.UniqueIdentifier, x.EmployeeId)))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) != 1)
                throw new OperationProblem(400, "المعلم أو المعيار المعتمد غير متاح.");
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM people.EmployeeProfile e JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE e.EmployeeId=@e AND u.UserId=@u;", ("@e", SqlDbType.UniqueIdentifier, x.EmployeeId), ("@u", SqlDbType.UniqueIdentifier, a.Id)))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0)
                throw new OperationProblem(403, "لا يمكنك تقييم نفسك.");
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM learning.SupervisoryVisit WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND SupersedesVisitId IS NULL AND Status IN('scheduled','in_progress') AND ScheduledAtUtc<DATEADD(minute,@duration,@at) AND @at<DATEADD(minute,DurationMinutes,ScheduledAtUtc) AND(SupervisorUserId=@u OR EmployeeId=@e);", ("@s", SqlDbType.UniqueIdentifier, school), ("@at", SqlDbType.DateTime2, x.ScheduledAt.UtcDateTime), ("@duration", SqlDbType.Int, x.DurationMinutes), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@e", SqlDbType.UniqueIdentifier, x.EmployeeId)))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0)
                throw new OperationProblem(409, "توجد زيارة أخرى للمعلم أو المشرف في الموعد نفسه.");
        var id = Guid.NewGuid();
        await using (var cmd = Command(c, t, "INSERT learning.SupervisoryVisit(SupervisoryVisitId,SchoolId,RubricId,EmployeeId,SupervisorUserId,ScheduledAtUtc,DurationMinutes) VALUES(@id,@s,@r,@e,@u,@at,@duration);", ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@r", SqlDbType.UniqueIdentifier, x.RubricId), ("@e", SqlDbType.UniqueIdentifier, x.EmployeeId), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@at", SqlDbType.DateTime2, x.ScheduledAt.UtcDateTime), ("@duration", SqlDbType.Int, x.DurationMinutes)))
            await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, "supervision.visit.create", "learning.SupervisoryVisit", id, new
        {
            x.Note,
            x.ScheduledAt
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
    public async Task<object> DecideAsync(AccountSession a, Guid? requested, Guid id, VisitDecisionInput x, CancellationToken ct)
    {
        Text(x.Recommendations, 3000, "التوصيات أو سبب الإجراء");
        if (x.Action is not ("save" or "complete" or "cancel" or "correct") || x.Ratings is null)
            throw new OperationProblem(400, "الإجراء غير صالح.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "supervision.manage", ct);
        var old = await Find(c, t, a, school, id, scope.Today, ct);
        Revision((string)old["revision"]!, x.Revision);
        var status = (string)old["status"]!;
        await using (var self = Command(c, t, "SELECT COUNT(*) FROM people.EmployeeProfile e JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE e.EmployeeId=@e AND u.UserId=@u;", ("@e", SqlDbType.UniqueIdentifier, old["employeeId"]), ("@u", SqlDbType.UniqueIdentifier, a.Id)))
            if (Convert.ToInt32(await self.ExecuteScalarAsync(ct)) > 0)
                throw new OperationProblem(403, "لا يمكنك تعديل تقييمك الشخصي.");
        if(x.Action=="complete"&&(DateTime)old["scheduledAt"]!>DateTime.UtcNow)throw new OperationProblem(409,"لم يحن موعد الزيارة بعد؛ لا يمكن إكمال تقييمها مسبقًا.");
        if (x.Action == "correct")
        {
            if (status != "completed")
                throw new OperationProblem(409, "التصحيح لإنشاء نسخة من زيارة مكتملة فقط.");
            var target = Guid.NewGuid();
            await using (var cmd = Command(c, t, "INSERT learning.SupervisoryVisit(SupervisoryVisitId,SchoolId,RubricId,EmployeeId,SupervisorUserId,ScheduledAtUtc,Status,Recommendations,SupersedesVisitId,DurationMinutes) VALUES(@new,@s,@rubric,@employee,@u,SYSUTCDATETIME(),'scheduled',@reason,@id,@duration);", ("@new", SqlDbType.UniqueIdentifier, target), ("@s", SqlDbType.UniqueIdentifier, school), ("@rubric", SqlDbType.UniqueIdentifier, old["rubricId"]), ("@employee", SqlDbType.UniqueIdentifier, old["employeeId"]), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@reason", SqlDbType.NVarChar, x.Recommendations.Trim()), ("@id", SqlDbType.UniqueIdentifier, id), ("@duration", SqlDbType.Int, old["durationMinutes"])))
                await cmd.ExecuteNonQueryAsync(ct);
            await Audit(c, t, a, school, scope.Org, "supervision.visit.correct", "learning.SupervisoryVisit", target, new
            {
                previous = id,
                reason = x.Recommendations
            }, ct);
            await t.CommitAsync(ct);
            return new
            {
                id = target
            };
        }
        if (status is not ("scheduled" or "in_progress"))
            throw new OperationProblem(409, "الزيارة مغلقة؛ استخدم مسار التصحيح للزيارة المكتملة.");
        if (x.Action != "cancel")
        {
            var max = new Dictionary<Guid, decimal>();
            await using (var cmd = Command(c, t, "SELECT RubricCriterionId,MaximumScore FROM learning.RubricCriterion WHERE RubricId=@r;", ("@r", SqlDbType.UniqueIdentifier, old["rubricId"])))
            await using (var r = await cmd.ExecuteReaderAsync(ct))
                while (await r.ReadAsync(ct))
                    max[r.GetGuid(0)] = r.GetDecimal(1);
            if (x.Ratings.Select(r => r.CriterionId).Distinct().Count() != x.Ratings.Count || x.Ratings.Any(r => !max.TryGetValue(r.CriterionId, out var value) || r.Score < 0 || r.Score > value || decimal.Round(r.Score, 4) != r.Score || r.Comment?.Length > 2000) || x.Action == "complete" && x.Ratings.Count != max.Count)
                throw new OperationProblem(400, "تحقق من درجات جميع بنود الزيارة وحدودها.");
            await using (var cmd = Command(c, t, "DELETE learning.VisitRating WHERE SchoolId=@s AND SupervisoryVisitId=@id;", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id)))
                await cmd.ExecuteNonQueryAsync(ct);
            foreach (var rating in x.Ratings)
            {
                await using var cmd = Command(c, t, "INSERT learning.VisitRating(SchoolId,SupervisoryVisitId,RubricId,RubricCriterionId,Score,Comment) VALUES(@s,@id,@r,@criterion,@score,@comment);", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@r", SqlDbType.UniqueIdentifier, old["rubricId"]), ("@criterion", SqlDbType.UniqueIdentifier, rating.CriterionId), ("@score", SqlDbType.Decimal, rating.Score), ("@comment", SqlDbType.NVarChar, rating.Comment));
                await cmd.ExecuteNonQueryAsync(ct);
            }
        }
        var next = x.Action == "complete" ? "completed" : x.Action == "cancel" ? "cancelled" : "in_progress";
        await using (var cmd = Command(c, t, "UPDATE learning.SupervisoryVisit SET Status=@status,Recommendations=@note,CompletedAtUtc=CASE WHEN @status='completed' THEN SYSUTCDATETIME() ELSE NULL END WHERE SupervisoryVisitId=@id;", ("@status", SqlDbType.VarChar, next), ("@note", SqlDbType.NVarChar, x.Recommendations.Trim()), ("@id", SqlDbType.UniqueIdentifier, id)))
            await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, "supervision.visit." + x.Action, "learning.SupervisoryVisit", id, new
        {
            x.Recommendations,
            x.Ratings,
            previous = status
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id,
            status = next
        };
    }
}
