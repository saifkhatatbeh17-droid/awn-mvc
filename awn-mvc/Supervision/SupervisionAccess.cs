using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Supervision;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SupervisionScopeInput(Guid SupervisorId, Guid? EmployeeId, Guid? SubjectId, DateOnly ValidFrom, DateOnly? ValidTo, [Required, StringLength(500)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RevokeScopeInput([Required] string Revision, [Required, StringLength(500)] string Note);
public sealed partial class SupervisionService
{
    public async Task<object> ScopesAsync(AccountSession a, Guid? requested, CancellationToken ct)
    {
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "supervision.assign", ct);
        var records = new List<object>();
        await using (var cmd = Command(c, null, "SELECT s.SupervisionScopeId AS id,s.SupervisorUserId AS supervisorId,COALESCE(NULLIF(sp.PreferredName,N''),NULLIF(CONCAT(sp.GivenName,N' ',sp.FamilyName),N' '),u.Username) AS supervisor,s.EmployeeId AS employeeId,CONCAT(p.GivenName,N' ',p.FamilyName) AS employeeName,s.SubjectId AS subjectId,su.Name AS subjectName,s.ValidFrom AS validFrom,s.ValidTo AS validTo,s.Status AS status,s.RowVersion AS revision FROM academic.SupervisionScope s JOIN security.UserAccount u ON u.UserId=s.SupervisorUserId LEFT JOIN people.Person sp ON sp.PersonId=u.PersonId LEFT JOIN people.EmployeeProfile e ON e.EmployeeId=s.EmployeeId LEFT JOIN people.Person p ON p.PersonId=e.PersonId LEFT JOIN academic.Subject su ON su.SubjectId=s.SubjectId WHERE s.SchoolId=@s ORDER BY s.ValidFrom DESC,s.SupervisionScopeId;", ("@s", SqlDbType.UniqueIdentifier, school)))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                records.Add(Row(r));
        var supervisors = new List<object>();
        await using (var cmd = Command(c, null, "SELECT DISTINCT u.UserId AS id,u.Username AS username,COALESCE(NULLIF(sp.PreferredName,N''),NULLIF(CONCAT(sp.GivenName,N' ',sp.FamilyName),N' '),u.Username) AS name FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId JOIN security.UserAccount u ON u.UserId=ur.UserId LEFT JOIN people.Person sp ON sp.PersonId=u.PersonId WHERE ur.SchoolId=@s AND r.Code='supervisor' AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME()) AND u.Status='active';", ("@s", SqlDbType.UniqueIdentifier, school)))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                supervisors.Add(Row(r));
        var employees = new List<object>();
        await using (var cmd = Command(c, null, "SELECT e.EmployeeId AS id,CONCAT(p.GivenName,N' ',p.FamilyName) AS name FROM people.EmployeeProfile e JOIN people.Person p ON p.PersonId=e.PersonId WHERE e.SchoolId=@s AND e.EmploymentStatus='active' ORDER BY e.EmployeeNumber;", ("@s", SqlDbType.UniqueIdentifier, school)))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                employees.Add(Row(r));
        var subjects = new List<object>();
        await using (var cmd = Command(c, null, "SELECT SubjectId AS id,Name AS name FROM academic.Subject WHERE SchoolId=@s AND Status='active' ORDER BY Name;", ("@s", SqlDbType.UniqueIdentifier, school)))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                subjects.Add(Row(r));
        return new
        {
            records,
            supervisors,
            employees,
            subjects,
            today = scope.Today
        };
    }
    public async Task<object> CreateScopeAsync(AccountSession a, Guid? requested, SupervisionScopeInput x, CancellationToken ct)
    {
        Text(x.Note, 500, "سبب الإسناد");
        if (x.EmployeeId is null && x.SubjectId is null || x.ValidTo < x.ValidFrom || x.ValidFrom.Year < 1900)
            throw new OperationProblem(400, "حدد معلمًا أو مادة وفترة صحيحة للنطاق.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "supervision.assign", ct);
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId JOIN security.UserAccount u ON u.UserId=ur.UserId WHERE ur.SchoolId=@s AND ur.UserId=@u AND r.Code='supervisor' AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME()) AND u.Status='active';", ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, x.SupervisorId)))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) == 0)
                throw new OperationProblem(400, "حساب المشرف غير مرتبط بالمدرسة بدور فعال.");
        if (x.EmployeeId is Guid employee)
        {
            await using var cmd = Command(c, t, "SELECT COUNT(*) FROM people.EmployeeProfile WHERE SchoolId=@s AND EmployeeId=@id AND EmploymentStatus='active';", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, employee));
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) != 1)
                throw new OperationProblem(400, "المعلم غير متاح.");
        }
        if (x.SubjectId is Guid subject)
        {
            await using var cmd = Command(c, t, "SELECT COUNT(*) FROM academic.Subject WHERE SchoolId=@s AND SubjectId=@id AND Status='active';", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, subject));
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) != 1)
                throw new OperationProblem(400, "المادة غير متاحة.");
        }
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, x.SupervisorId), ("@e", SqlDbType.UniqueIdentifier, x.EmployeeId), ("@subject", SqlDbType.UniqueIdentifier, x.SubjectId), ("@from", SqlDbType.Date, x.ValidFrom.ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, x.ValidTo?.ToDateTime(TimeOnly.MinValue)) };
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM academic.SupervisionScope WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND SupervisorUserId=@u AND Status='active' AND(EmployeeId=@e OR(EmployeeId IS NULL AND @e IS NULL)) AND(SubjectId=@subject OR(SubjectId IS NULL AND @subject IS NULL)) AND ValidFrom<=COALESCE(@to,'99991231') AND COALESCE(ValidTo,'99991231')>=@from;", ps))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0)
                throw new OperationProblem(409, "يوجد نطاق مماثل متداخل لهذا المشرف.");
        var id = Guid.NewGuid();
        await using (var cmd = Command(c, t, "INSERT academic.SupervisionScope(SupervisionScopeId,SchoolId,SupervisorUserId,EmployeeId,SubjectId,ValidFrom,ValidTo,CreatedByUserId) VALUES(@id,@s,@u,@e,@subject,@from,@to,@actor);", ps.Concat(new (string, SqlDbType, object?)[] { ("@id", SqlDbType.UniqueIdentifier, id), ("@actor", SqlDbType.UniqueIdentifier, a.Id) }).ToArray()))
            await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, "supervision.scope.create", "academic.SupervisionScope", id, new
        {
            x.Note,
            x.SupervisorId,
            x.EmployeeId,
            x.SubjectId,
            x.ValidFrom,
            x.ValidTo
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
    public async Task<object> RevokeScopeAsync(AccountSession a, Guid? requested, Guid id, RevokeScopeInput x, CancellationToken ct)
    {
        Text(x.Note, 500, "سبب سحب النطاق");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "supervision.assign", ct);
        byte[] revision;
        try
        {
            revision = Convert.FromBase64String(x.Revision);
        }
        catch (FormatException) { throw new OperationProblem(400, "نسخة السجل غير صالحة."); }
        await using (var cmd = Command(c, t, "UPDATE academic.SupervisionScope SET Status='revoked' WHERE SchoolId=@s AND SupervisionScopeId=@id AND Status='active' AND RowVersion=@revision;", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@revision", SqlDbType.Timestamp, revision)))
            if (await cmd.ExecuteNonQueryAsync(ct) != 1)
                throw new OperationProblem(409, "النطاق تغير أو سبق سحبه؛ حدّث القائمة.");
        await Audit(c, t, a, school, scope.Org, "supervision.scope.revoke", "academic.SupervisionScope", id, new
        {
            x.Note
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
}
