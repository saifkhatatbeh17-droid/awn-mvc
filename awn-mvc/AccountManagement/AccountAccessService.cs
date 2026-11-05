using System.Data;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.AccountManagement;

public sealed class AccountAccessService(SqlAccountStore accounts, MemoryTicketStore tickets)
{
    private static void RequireRoot(AccountSession a)
    {
        if (!AdminAccountManagement.CanManage(a))
            throw new OperationProblem(403, "إدارة إسنادات الحسابات متاحة لمدير المنظومة.");
    }
    public async Task<object> UsersAsync(AccountSession a, Guid schoolId, string? search, int offset, int limit, CancellationToken cancellation)
    {
        RequireRoot(a);
        Paging(offset, limit);
        if (search?.Length > 100)
            throw new OperationProblem(400, "عبارة البحث طويلة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(cancellation);
        await Scope(c, null, a, schoolId, "security.roles.manage", cancellation);
        var records = new List<object>();
        var ps = new (string, SqlDbType, object?)[] { ("@q", SqlDbType.NVarChar, string.IsNullOrWhiteSpace(search) ? null : search.Trim()), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        const string from = "FROM security.UserAccount u LEFT JOIN people.Person p ON p.PersonId=u.PersonId WHERE(@q IS NULL OR CHARINDEX(@q,CONCAT(u.Username,N' ',p.PreferredName,N' ',p.GivenName,N' ',p.FamilyName))>0)";
        await using var count = Command(c, null, "SELECT COUNT(*) " + from, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(cancellation));
        await using (var cmd = Command(c, null, "SELECT u.UserId AS id,u.Username AS username,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS name,u.Status AS status,u.RowVersion AS revision " + from + " ORDER BY u.Username,u.UserId OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(cancellation))
            while (await r.ReadAsync(cancellation))
                records.Add(Row(r));
        return new
        {
            records,
            total,
            offset,
            limit
        };

    }
    public async Task<object> GrantsAsync(AccountSession a, Guid user, Guid schoolId, CancellationToken cancellation)
    {
        RequireRoot(a);
        await using var c = accounts.Connect();
        await c.OpenAsync(cancellation);
        await Scope(c, null, a, schoolId, "security.roles.manage", cancellation);
        var records = new List<object>();
        await using var cmd = Command(c, null, "SELECT ur.UserRoleId AS id,r.Code AS role,ur.Status AS status,ur.ValidFrom AS validFrom,ur.ValidTo AS validTo FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId WHERE ur.UserId=@u AND ur.SchoolId=@s ORDER BY ur.ValidFrom DESC,ur.UserRoleId;", ("@u", SqlDbType.UniqueIdentifier, user), ("@s", SqlDbType.UniqueIdentifier, schoolId));
        await using var r = await cmd.ExecuteReaderAsync(cancellation);
        while (await r.ReadAsync(cancellation))
            records.Add(Row(r));
        return new
        {
            records
        };

    }
    public async Task<object> GrantAsync(AccountSession a, Guid schoolId, AccessGrantInput input, CancellationToken cancellation)
    {
        RequireRoot(a);
        Text(input.Note, 500, "سبب إسناد الدور");
        if (!new[] { "principal", "supervisor", "teacher", "student", "parent", "school_admin", "finance_officer", "hr_officer", "payroll_officer", "admissions_officer", "receptionist", "service_staff", "clinic_staff", "transport_officer" }.Contains(input.Role))
            throw new OperationProblem(400, "الدور غير متاح في هذه المرحلة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(cancellation);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        var scope = await Scope(c, t, a, schoolId, "security.roles.manage", cancellation);
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM security.UserAccount WHERE UserId=@u AND Status='active';", ("@u", SqlDbType.UniqueIdentifier, input.UserId)))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(cancellation)) != 1)
                throw new OperationProblem(404, "الحساب غير متاح أو غير فعال.");
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM security.UserRole ur WITH(UPDLOCK,HOLDLOCK) JOIN security.Role r ON r.RoleId=ur.RoleId WHERE ur.UserId=@u AND ur.SchoolId=@s AND r.Code=@role AND ur.Status='active' AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME());", ("@u", SqlDbType.UniqueIdentifier, input.UserId), ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@role", SqlDbType.VarChar, input.Role)))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(cancellation)) > 0)
                throw new OperationProblem(409, "الدور مسند بالفعل لهذا الحساب في المدرسة.");
        var id = Guid.NewGuid();
        await using (var cmd = Command(c, t, "INSERT security.UserRole(UserRoleId,UserId,RoleId,OrganizationId,SchoolId,GrantedByUserId) SELECT @id,@u,RoleId,@o,@s,@actor FROM security.Role WHERE Code=@role;IF EXISTS(SELECT 1 FROM security.SchoolMembership WITH(UPDLOCK,HOLDLOCK) WHERE UserId=@u AND SchoolId=@s AND MemberType=@role AND ValidFrom=@today) UPDATE security.SchoolMembership SET Status='active',ValidTo=NULL WHERE UserId=@u AND SchoolId=@s AND MemberType=@role AND ValidFrom=@today;ELSE IF NOT EXISTS(SELECT 1 FROM security.SchoolMembership WHERE UserId=@u AND SchoolId=@s AND MemberType=@role AND Status='active' AND ValidFrom<=@today AND(ValidTo IS NULL OR ValidTo>=@today)) INSERT security.SchoolMembership(UserId,SchoolId,MemberType,ValidFrom) VALUES(@u,@s,@role,@today);", ("@id", SqlDbType.UniqueIdentifier, id), ("@u", SqlDbType.UniqueIdentifier, input.UserId), ("@o", SqlDbType.UniqueIdentifier, scope.Org), ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@actor", SqlDbType.UniqueIdentifier, a.Id), ("@role", SqlDbType.VarChar, input.Role), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue))))
            await cmd.ExecuteNonQueryAsync(cancellation);
        await Audit(c, t, a, schoolId, scope.Org, "access.grant", "security.UserRole", id, new
        {
            input.UserId,
            input.Role,
            input.Note
        }, cancellation);
        await t.CommitAsync(cancellation);
        return new
        {
            id
        };

    }
    public async Task<object> RevokeAsync(AccountSession a, Guid grant, Guid schoolId, AccessRevokeInput input, CancellationToken cancellation)
    {
        RequireRoot(a);
        Text(input.Note, 500, "سبب سحب الدور");
        await using var c = accounts.Connect();
        await c.OpenAsync(cancellation);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        var scope = await Scope(c, t, a, schoolId, "security.roles.manage", cancellation);
        Guid user;
        string role;
        await using (var cmd = Command(c, t, "SELECT ur.UserId,r.Code FROM security.UserRole ur WITH(UPDLOCK,HOLDLOCK) JOIN security.Role r ON r.RoleId=ur.RoleId WHERE ur.UserRoleId=@id AND ur.SchoolId=@s AND ur.Status='active';", ("@id", SqlDbType.UniqueIdentifier, grant), ("@s", SqlDbType.UniqueIdentifier, schoolId)))
        await using (var r = await cmd.ExecuteReaderAsync(cancellation))
        {
            if (!await r.ReadAsync(cancellation))
                throw new OperationProblem(409, "الإسناد غير متاح أو سبق سحبه.");
            user = r.GetGuid(0);
            role = r.GetString(1);
        }
        if (user == a.Id)
            throw new OperationProblem(409, "لا تسحب إسناد حسابك الحالي من هذه الشاشة.");
        await using (var cmd = Command(c, t, "UPDATE security.UserRole SET Status='revoked' WHERE UserRoleId=@id;UPDATE security.SchoolMembership SET Status='ended',ValidTo=CASE WHEN ValidFrom<=@today THEN @today ELSE ValidFrom END WHERE UserId=@u AND SchoolId=@s AND MemberType=@role AND Status='active';", ("@id", SqlDbType.UniqueIdentifier, grant), ("@u", SqlDbType.UniqueIdentifier, user), ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@role", SqlDbType.VarChar, role), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue))))
            await cmd.ExecuteNonQueryAsync(cancellation);
        await Audit(c, t, a, schoolId, scope.Org, "access.revoke", "security.UserRole", grant, new
        {
            user,
            role,
            input.Note
        }, cancellation);
        await t.CommitAsync(cancellation);
        tickets.RevokeUser(user);
        return new
        {
            id = grant
        };

    }
    public async Task<object> BasicsAsync(AccountSession a, Guid user, Guid schoolId, AccountBasicsInput input, CancellationToken cancellation)
    {
        RequireRoot(a);
        Text(input.Name, 100, "الاسم");
        Text(input.Username, 50, "اسم الدخول");
        Text(input.Note, 500, "سبب تعديل الحساب");
        var normalized = AccountRules.Normalize(input.Username);
        if (input.Username.Trim().Length < 3 || normalized.Length > 120)
            throw new OperationProblem(400, "اسم الدخول غير صالح.");
        byte[] revision;
        try
        {
            revision = Convert.FromBase64String(input.Revision);
        }
        catch (FormatException) { throw new OperationProblem(400, "نسخة الحساب غير صالحة."); }
        await using var c = accounts.Connect();
        await c.OpenAsync(cancellation);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        var scope = await Scope(c, t, a, schoolId, "users.manage", cancellation);
        Guid? person;
        await using (var cmd = Command(c, t, "SELECT PersonId FROM security.UserAccount WITH(UPDLOCK,HOLDLOCK) WHERE UserId=@u AND RowVersion=@revision AND NOT EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId WHERE ur.UserId=@u AND ur.Status='active' AND r.Code='platform_owner');", ("@u", SqlDbType.UniqueIdentifier, user), ("@revision", SqlDbType.Timestamp, revision)))
        await using (var r = await cmd.ExecuteReaderAsync(cancellation))
        {
            if (!await r.ReadAsync(cancellation))
                throw new OperationProblem(409, "الحساب تغير أو غير متاح للإجراء.");
            person = r.IsDBNull(0) ? null : r.GetGuid(0);
        }
        if (person is null)
        {
            person = Guid.NewGuid();
            await using var cmd = Command(c, t, "INSERT people.Person(PersonId,GivenName,FamilyName,PreferredName) VALUES(@id,@name,N'',@name);", ("@id", SqlDbType.UniqueIdentifier, person), ("@name", SqlDbType.NVarChar, input.Name.Trim()));
            await cmd.ExecuteNonQueryAsync(cancellation);
        }
        else
        {
            await using var cmd = Command(c, t, "UPDATE people.Person SET PreferredName=@name WHERE PersonId=@id;", ("@id", SqlDbType.UniqueIdentifier, person), ("@name", SqlDbType.NVarChar, input.Name.Trim()));
            await cmd.ExecuteNonQueryAsync(cancellation);
        }
        await using (var cmd = Command(c, t, "UPDATE security.UserAccount SET Username=@name,NormalizedUsername=@normalized,PersonId=@person WHERE UserId=@u;", ("@u", SqlDbType.UniqueIdentifier, user), ("@name", SqlDbType.NVarChar, input.Username.Trim()), ("@normalized", SqlDbType.NVarChar, normalized), ("@person", SqlDbType.UniqueIdentifier, person)))
            await cmd.ExecuteNonQueryAsync(cancellation);
        await Audit(c, t, a, schoolId, scope.Org, "access.basics", "security.UserAccount", user, new
        {
            input.Note
        }, cancellation);
        await t.CommitAsync(cancellation);
        return new
        {
            id = user
        };

    }
}
