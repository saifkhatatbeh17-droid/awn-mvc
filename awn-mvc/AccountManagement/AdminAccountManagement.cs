using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json;
using awn_mvc.Authentication;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;

namespace awn_mvc.AccountManagement;

public sealed record AccountInput([Required, StringLength(100, MinimumLength = 2)] string Name,
    [Required, StringLength(50, MinimumLength = 3)] string Username, [Required] string Role, [Required] string Scope, string? Revision, Guid? GrantId);
public sealed record AccountStatusInput([Required] bool? IsActive, [Required] string Revision);
public sealed class AccountProblem(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}

public sealed class AdminAccountManagement(SqlAccountStore accounts, IPasswordHasher<Account> hasher, IConfiguration configuration, IWebHostEnvironment environment, MemoryTicketStore tickets)
{
    /// <summary>The temporary password of the account created by the last SaveAsync call on this scoped instance.</summary>
    public string? IssuedTemporaryPassword { get; private set; }

    // QA tooling may provision accounts with one shared password, but only in Development.
    // Every other environment issues a unique temporary password that must be changed at first sign-in.
    private (string Password, bool MustChange) NewCredential()
    {
        var shared = configuration["AccountProvisioning:InitialPassword"];
        if (environment.IsDevelopment() && !string.IsNullOrEmpty(shared) && shared.Length >= 12)
            return (shared, false);
        return (PasswordRules.Temporary(), true);
    }

    public static bool CanManage(AccountSession actor) => actor.OrganizationId is null && actor.SchoolId is null && actor.SqlRole is "admin";
    private static void RequireManager(AccountSession actor)
    {
        if (!CanManage(actor))
            throw new AccountProblem(403, "إدارة الحسابات متاحة حاليًا لمدير المنظومة فقط.");
    }
    private static byte[] Revision(string? revision)
    {
        try
        {
            var bytes = Convert.FromBase64String(revision ?? "");
            if (bytes.Length == 8)
                return bytes;
        }
        catch (FormatException) { }
        throw new AccountProblem(409, "حدّث قائمة الحسابات وأعد المحاولة.");
    }
    private static SqlCommand Command(SqlConnection c, SqlTransaction t, string sql, params (string Name, SqlDbType Type, object? Value)[] parameters)
    {
        var command = new SqlCommand(sql, c, t);
        foreach (var p in parameters)
            command.Parameters.Add(p.Name, p.Type).Value = p.Value ?? DBNull.Value;
        return command;
    }

    private static async Task<(Guid? Organization, Guid? School)> ScopeAsync(SqlConnection connection, SqlTransaction transaction, string scope, string role, CancellationToken cancellation)
    {
        if (!new[] { "admin", "principal", "supervisor", "teacher", "student", "parent" }.Contains(role))
            throw new AccountProblem(400, "الدور غير مدعوم.");
        if (scope == "global")
        {
            if (role != "admin")
                throw new AccountProblem(400, "اختر مدرسة فعلية لهذا الدور قبل إنشاء الحساب.");
            return (null, null);
        }
        if (role == "admin" && scope != "global")
            throw new AccountProblem(400, "حساب الآدمن عام؛ اختر نطاق النظام لهذا الدور.");
        var parts = scope.Split(':', 2);
        if (parts.Length != 2 || !Guid.TryParse(parts[1], out var id))
            throw new AccountProblem(400, "نطاق الحساب غير صالح.");
        if (parts[0] == "org")
            throw new AccountProblem(400, "هذا الدور يحتاج مدرسة محددة.");
        await using var command = Command(connection, transaction, parts[0] switch
        {
            "org" => "SELECT OrganizationId,CAST(NULL AS uniqueidentifier) FROM core.Organization WITH(UPDLOCK,HOLDLOCK) WHERE OrganizationId=@id AND Status='active';",
            "school" => "SELECT s.OrganizationId,s.SchoolId FROM core.School s WITH(UPDLOCK,HOLDLOCK) JOIN core.Organization o ON o.OrganizationId=s.OrganizationId WHERE s.SchoolId=@id AND s.Status='active' AND o.Status='active';",
            _ => throw new AccountProblem(400, "نطاق الحساب غير صالح.")
        }, ("@id", SqlDbType.UniqueIdentifier, id));
        Guid? organization, school;
        await using (var reader = await command.ExecuteReaderAsync(cancellation))
        {
            if (!await reader.ReadAsync(cancellation))
                throw new AccountProblem(400, "المؤسسة أو المدرسة غير موجودة أو غير نشطة.");
            organization = reader.GetGuid(0);
            school = reader.IsDBNull(1) ? null : reader.GetGuid(1);
        }
        await using var license = Command(connection, transaction, "EXEC core.AssertOrganizationLicense @OrganizationId=@organization;", ("@organization", SqlDbType.UniqueIdentifier, organization));
        await license.ExecuteNonQueryAsync(cancellation);
        return (organization, school);
    }

    public async Task<Guid> SaveAsync(AccountSession actor, Guid? id, AccountInput input, CancellationToken cancellation)
    {
        RequireManager(actor);
        var name = input.Name.Trim();
        var username = input.Username.Trim();
        var normalized = AccountRules.Normalize(username);
        if (name.Length < 2 || username.Length < 3 || normalized.Length > 120)
            throw new AccountProblem(400, "تحقق من الاسم واسم الدخول.");
        var expected = id is null ? null : Revision(input.Revision);
        await using var connection = accounts.Connect();
        await connection.OpenAsync(cancellation);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        if (!await SqlPermissionGate.AllowsAsync(connection, transaction, actor, "users.manage", cancellation) || !await SqlPermissionGate.AllowsAsync(connection, transaction, actor, "security.roles.manage", cancellation))
            throw new AccountProblem(403, "لا تملك صلاحية إدارة الحسابات والأدوار.");
        var scope = await ScopeAsync(connection, transaction, input.Scope, input.Role, cancellation);
        var target = id ?? Guid.NewGuid();
        Guid person = Guid.NewGuid();
        Guid grant = Guid.NewGuid();
        Guid? oldOrg = null, oldSchool = null;
        string? oldRole = null;
        if (id is Guid existing)
        {
            await using var account = Command(connection, transaction, "SELECT PersonId,RowVersion FROM security.UserAccount WITH(UPDLOCK,HOLDLOCK) WHERE UserId=@id;", ("@id", SqlDbType.UniqueIdentifier, existing));
            await using (var reader = await account.ExecuteReaderAsync(cancellation))
            {
                if (!await reader.ReadAsync(cancellation))
                    throw new AccountProblem(404, "الحساب غير موجود.");
                if (!reader.GetFieldValue<byte[]>(1).SequenceEqual(expected!))
                    throw new AccountProblem(409, "عُدّل الحساب. حدّث القائمة قبل الحفظ.");
                if (!reader.IsDBNull(0))
                    person = reader.GetGuid(0);
            }
            await using var role = Command(connection, transaction, "SELECT ur.UserRoleId,r.Code,ur.OrganizationId,ur.SchoolId FROM security.UserRole ur WITH(UPDLOCK,HOLDLOCK) JOIN security.Role r ON r.RoleId=ur.RoleId WHERE ur.UserId=@id AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND (ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME());", ("@id", SqlDbType.UniqueIdentifier, existing));
            await using (var reader = await role.ExecuteReaderAsync(cancellation))
            {
                if (!await reader.ReadAsync(cancellation))
                    throw new AccountProblem(409, "هذا الحساب يحتاج إدارة إسنادات الأدوار بشكل مستقل.");
                grant = reader.GetGuid(0);
                oldRole = reader.GetString(1);
                oldOrg = reader.IsDBNull(2) ? null : reader.GetGuid(2);
                oldSchool = reader.IsDBNull(3) ? null : reader.GetGuid(3);
                if (input.GrantId != grant || await reader.ReadAsync(cancellation))
                    throw new AccountProblem(409, "إسنادات الحساب تغيّرت أو متعددة. حدّث القائمة وراجعها.");
            }
            if (target == actor.Id && (oldRole != input.Role || oldOrg != scope.Organization || oldSchool != scope.School))
                throw new AccountProblem(409, "لا يمكنك تغيير دور أو نطاق حسابك الحالي.");
        }
        await using (var unique = Command(connection, transaction, "SELECT COUNT(*) FROM security.UserAccount WITH(UPDLOCK,HOLDLOCK) WHERE NormalizedUsername=@name AND UserId<>@id;", ("@name", SqlDbType.NVarChar, normalized), ("@id", SqlDbType.UniqueIdentifier, target)))
            if (Convert.ToInt32(await unique.ExecuteScalarAsync(cancellation)) != 0)
                throw new AccountProblem(409, "اسم الدخول مستخدم بالفعل.");
        var parts = name.Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        await using (var personCommand = Command(connection, transaction, "IF EXISTS(SELECT 1 FROM people.Person WHERE PersonId=@person) UPDATE people.Person SET PreferredName=@name WHERE PersonId=@person; ELSE INSERT people.Person(PersonId,GivenName,FamilyName,PreferredName) VALUES(@person,@given,@family,@name);", ("@person", SqlDbType.UniqueIdentifier, person), ("@name", SqlDbType.NVarChar, name), ("@given", SqlDbType.NVarChar, parts[0]), ("@family", SqlDbType.NVarChar, parts.Length > 1 ? parts[1] : "")))
            await personCommand.ExecuteNonQueryAsync(cancellation);
        if (id is null)
        {
            var (initial, mustChange) = NewCredential();
            var account = new Account(target, username, name, "", AccountRules.Scheme, "active", 0, null);
            await using var create = Command(connection, transaction, "INSERT security.UserAccount(UserId,PersonId,Username,NormalizedUsername,CredentialHash,CredentialScheme,Status,MustChangePassword) VALUES(@id,@person,@username,@normalized,@hash,@scheme,'active',@must);", ("@must", SqlDbType.Bit, mustChange), ("@id", SqlDbType.UniqueIdentifier, target), ("@person", SqlDbType.UniqueIdentifier, person), ("@username", SqlDbType.NVarChar, username), ("@normalized", SqlDbType.NVarChar, normalized), ("@hash", SqlDbType.NVarChar, hasher.HashPassword(account, initial)), ("@scheme", SqlDbType.NVarChar, AccountRules.Scheme));
            await create.ExecuteNonQueryAsync(cancellation);
            IssuedTemporaryPassword = mustChange ? initial : null;
        }
        else
        {
            await using var update = Command(connection, transaction, "UPDATE security.UserAccount SET PersonId=@person,Username=@username,NormalizedUsername=@normalized WHERE UserId=@id AND RowVersion=@revision;", ("@person", SqlDbType.UniqueIdentifier, person), ("@username", SqlDbType.NVarChar, username), ("@normalized", SqlDbType.NVarChar, normalized), ("@id", SqlDbType.UniqueIdentifier, target), ("@revision", SqlDbType.Timestamp, expected));
            if (await update.ExecuteNonQueryAsync(cancellation) != 1)
                throw new AccountProblem(409, "الحساب تغيّر قبل الحفظ.");
        }
        if (id is null || oldRole != input.Role || oldOrg != scope.Organization || oldSchool != scope.School)
        {
            if (id is not null)
            {
                await using var revoke = Command(connection, transaction, "UPDATE security.UserRole SET Status='revoked' WHERE UserRoleId=@grant;", ("@grant", SqlDbType.UniqueIdentifier, grant));
                await revoke.ExecuteNonQueryAsync(cancellation);
            }
            await using var assign = Command(connection, transaction, "INSERT security.UserRole(UserId,RoleId,OrganizationId,SchoolId,GrantedByUserId) SELECT @id,RoleId,@org,@school,@actor FROM security.Role WHERE Code=@role;", ("@id", SqlDbType.UniqueIdentifier, target), ("@org", SqlDbType.UniqueIdentifier, scope.Organization), ("@school", SqlDbType.UniqueIdentifier, scope.School), ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@role", SqlDbType.VarChar, input.Role));
            if (await assign.ExecuteNonQueryAsync(cancellation) != 1)
                throw new AccountProblem(409, "الدور المطلوب غير متوفر.");
        }
        if (id is not null && oldSchool is Guid previousSchool && (oldSchool != scope.School || oldRole != input.Role))
        {
            await using var endMembership = Command(connection, transaction, "UPDATE security.SchoolMembership SET Status='ended',ValidTo=CONVERT(date,SYSUTCDATETIME()) WHERE UserId=@id AND SchoolId=@school AND MemberType=@type AND Status='active';", ("@id", SqlDbType.UniqueIdentifier, target), ("@school", SqlDbType.UniqueIdentifier, previousSchool), ("@type", SqlDbType.VarChar, oldRole));
            await endMembership.ExecuteNonQueryAsync(cancellation);
        }
        if (scope.School is Guid currentSchool)
        {
            await using var membership = Command(connection, transaction, "IF NOT EXISTS(SELECT 1 FROM security.SchoolMembership WITH(UPDLOCK,HOLDLOCK) WHERE UserId=@id AND SchoolId=@school AND MemberType=@type AND Status='active' AND (ValidTo IS NULL OR ValidTo>=CONVERT(date,SYSUTCDATETIME()))) BEGIN IF EXISTS(SELECT 1 FROM security.SchoolMembership WHERE UserId=@id AND SchoolId=@school AND MemberType=@type AND ValidFrom=CONVERT(date,SYSUTCDATETIME())) UPDATE security.SchoolMembership SET Status='active',ValidTo=NULL WHERE UserId=@id AND SchoolId=@school AND MemberType=@type AND ValidFrom=CONVERT(date,SYSUTCDATETIME()); ELSE INSERT security.SchoolMembership(UserId,SchoolId,MemberType) VALUES(@id,@school,@type); END;", ("@id", SqlDbType.UniqueIdentifier, target), ("@school", SqlDbType.UniqueIdentifier, currentSchool), ("@type", SqlDbType.VarChar, input.Role));
            await membership.ExecuteNonQueryAsync(cancellation);
        }
        await AuditAsync(connection, transaction, actor, target, id is null ? "users.create" : "users.update", scope.Organization, scope.School, cancellation);
        await transaction.CommitAsync(cancellation);
        if (id is not null && (oldRole != input.Role || oldOrg != scope.Organization || oldSchool != scope.School))
            tickets.RevokeUser(target);
        return target;
    }

    /// <summary>
    /// Creates a parent account on a person who is already recorded (the guardian named on an admission),
    /// inside the caller's transaction, so the family is not entered a second time. Same rules as SaveAsync:
    /// platform account manager only, unique username, temporary password to change at first sign-in.
    /// </summary>
    public async Task<(Guid UserId, string? TemporaryPassword)> CreateParentForPersonAsync(SqlConnection connection, SqlTransaction transaction, AccountSession actor, Guid organization, Guid school, Guid person, string username, CancellationToken cancellation)
    {
        RequireManager(actor);
        username = username.Trim();
        var normalized = AccountRules.Normalize(username);
        if (username.Length < 3 || username.Length > 50 || normalized.Length > 120)
            throw new AccountProblem(400, "اسم دخول ولي الأمر بين 3 و50 حرفاً.");
        if (!await SqlPermissionGate.AllowsAsync(connection, transaction, actor, "users.manage", cancellation) || !await SqlPermissionGate.AllowsAsync(connection, transaction, actor, "security.roles.manage", cancellation))
            throw new AccountProblem(403, "إنشاء حساب ولي الأمر يحتاج صلاحية إدارة الحسابات.");
        await using (var unique = Command(connection, transaction, "SELECT COUNT(*) FROM security.UserAccount WITH(UPDLOCK,HOLDLOCK) WHERE NormalizedUsername=@name;", ("@name", SqlDbType.NVarChar, normalized)))
            if (Convert.ToInt32(await unique.ExecuteScalarAsync(cancellation)) != 0)
                throw new AccountProblem(409, "اسم الدخول مستخدم بالفعل.");
        string name;
        await using (var owner = Command(connection, transaction, "SELECT CONCAT(p.GivenName,N' ',p.FamilyName),(SELECT COUNT(*) FROM security.UserAccount u WITH(UPDLOCK,HOLDLOCK) WHERE u.PersonId=p.PersonId) FROM people.Person p WHERE p.PersonId=@person;", ("@person", SqlDbType.UniqueIdentifier, person)))
        await using (var reader = await owner.ExecuteReaderAsync(cancellation))
        {
            if (!await reader.ReadAsync(cancellation))
                throw new AccountProblem(404, "ولي الأمر غير موجود.");
            if (reader.GetInt32(1) > 0)
                throw new AccountProblem(409, "لولي الأمر حساب دخول بالفعل.");
            name = reader.GetString(0).Trim();
        }
        var target = Guid.NewGuid();
        var (initial, mustChange) = NewCredential();
        var account = new Account(target, username, name, "", AccountRules.Scheme, "active", 0, null);
        await using (var create = Command(connection, transaction, "INSERT security.UserAccount(UserId,PersonId,Username,NormalizedUsername,CredentialHash,CredentialScheme,Status,MustChangePassword) VALUES(@id,@person,@username,@normalized,@hash,@scheme,'active',@must);", ("@must", SqlDbType.Bit, mustChange), ("@id", SqlDbType.UniqueIdentifier, target), ("@person", SqlDbType.UniqueIdentifier, person), ("@username", SqlDbType.NVarChar, username), ("@normalized", SqlDbType.NVarChar, normalized), ("@hash", SqlDbType.NVarChar, hasher.HashPassword(account, initial)), ("@scheme", SqlDbType.NVarChar, AccountRules.Scheme)))
            await create.ExecuteNonQueryAsync(cancellation);
        await using (var assign = Command(connection, transaction, "INSERT security.UserRole(UserId,RoleId,OrganizationId,SchoolId,GrantedByUserId) SELECT @id,RoleId,@org,@school,@actor FROM security.Role WHERE Code='parent';", ("@id", SqlDbType.UniqueIdentifier, target), ("@org", SqlDbType.UniqueIdentifier, organization), ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, actor.Id)))
            if (await assign.ExecuteNonQueryAsync(cancellation) != 1)
                throw new AccountProblem(409, "دور ولي الأمر غير متوفر.");
        await using (var membership = Command(connection, transaction, "INSERT security.SchoolMembership(UserId,SchoolId,MemberType) VALUES(@id,@school,'parent');", ("@id", SqlDbType.UniqueIdentifier, target), ("@school", SqlDbType.UniqueIdentifier, school)))
            await membership.ExecuteNonQueryAsync(cancellation);
        await AuditAsync(connection, transaction, actor, target, "users.create", organization, school, cancellation);
        return (target, mustChange ? initial : null);
    }

    public async Task StatusAsync(AccountSession actor, Guid id, AccountStatusInput input, CancellationToken cancellation)
    {
        RequireManager(actor);
        if (actor.Id == id)
            throw new AccountProblem(409, "لا يمكنك تغيير حالة حسابك الحالي.");
        var revision = Revision(input.Revision);
        await using var connection = accounts.Connect();
        await connection.OpenAsync(cancellation);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        if (!await SqlPermissionGate.AllowsAsync(connection, transaction, actor, "users.manage", cancellation))
            throw new AccountProblem(403, "لا تملك صلاحية تعديل الحسابات.");
        await using var check = Command(connection, transaction, "SELECT u.Status,u.CredentialHash FROM security.UserAccount u WITH(UPDLOCK,HOLDLOCK) WHERE u.UserId=@id;", ("@id", SqlDbType.UniqueIdentifier, id));
        await using (var reader = await check.ExecuteReaderAsync(cancellation))
        {
            if (!await reader.ReadAsync(cancellation))
                throw new AccountProblem(404, "الحساب غير متاح لهذا الإجراء.");
            if (reader.GetString(0) is "closed" or "pending" || reader.IsDBNull(1))
                throw new AccountProblem(409, "لا يمكن تفعيل هذا الحساب من هذه الشاشة.");
        }
        await using var update = Command(connection, transaction, "UPDATE security.UserAccount SET Status=@status,FailedSignInCount=0,LockedUntilUtc=NULL WHERE UserId=@id AND RowVersion=@revision;", ("@status", SqlDbType.VarChar, input.IsActive == true ? "active" : "disabled"), ("@id", SqlDbType.UniqueIdentifier, id), ("@revision", SqlDbType.Timestamp, revision));
        if (await update.ExecuteNonQueryAsync(cancellation) != 1)
            throw new AccountProblem(409, "الحساب تغيّر. حدّث القائمة قبل تعديل حالته.");
        await AuditAsync(connection, transaction, actor, id, input.IsActive == true ? "users.activate" : "users.deactivate", null, null, cancellation);
        await transaction.CommitAsync(cancellation);
        tickets.RevokeUser(id);
    }
    /// <summary>Issues a new temporary password, unlocks the account and ends its sessions.</summary>
    public async Task<string> ResetPasswordAsync(AccountSession actor, Guid id, CancellationToken cancellation)
    {
        RequireManager(actor);
        if (actor.Id == id)
            throw new AccountProblem(409, "غيّر كلمة مرور حسابك من نافذة تغيير كلمة المرور.");
        await using var connection = accounts.Connect();
        await connection.OpenAsync(cancellation);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        if (!await SqlPermissionGate.AllowsAsync(connection, transaction, actor, "users.manage", cancellation))
            throw new AccountProblem(403, "لا تملك صلاحية تعديل الحسابات.");
        string username;
        await using (var check = Command(connection, transaction, "SELECT Username,Status FROM security.UserAccount WITH(UPDLOCK,HOLDLOCK) WHERE UserId=@id;", ("@id", SqlDbType.UniqueIdentifier, id)))
        await using (var reader = await check.ExecuteReaderAsync(cancellation))
        {
            if (!await reader.ReadAsync(cancellation))
                throw new AccountProblem(404, "الحساب غير موجود.");
            if (reader.GetString(1) is "closed")
                throw new AccountProblem(409, "لا يمكن إعادة تعيين كلمة مرور حساب مغلق.");
            username = reader.GetString(0);
        }
        var temporary = PasswordRules.Temporary();
        var account = new Account(id, username, username, "", AccountRules.Scheme, "active", 0, null);
        await using (var update = Command(connection, transaction, "UPDATE security.UserAccount SET CredentialHash=@hash,CredentialScheme=@scheme,MustChangePassword=1,PasswordChangedAtUtc=SYSUTCDATETIME(),FailedSignInCount=0,LockedUntilUtc=NULL WHERE UserId=@id;",
            ("@hash", SqlDbType.NVarChar, hasher.HashPassword(account, temporary)), ("@scheme", SqlDbType.NVarChar, AccountRules.Scheme), ("@id", SqlDbType.UniqueIdentifier, id)))
            await update.ExecuteNonQueryAsync(cancellation);
        await AuditAsync(connection, transaction, actor, id, "users.password.reset", null, null, cancellation);
        await transaction.CommitAsync(cancellation);
        tickets.RevokeUser(id);
        return temporary;
    }

    private static async Task AuditAsync(SqlConnection c, SqlTransaction t, AccountSession actor, Guid target, string action, Guid? org, Guid? school, CancellationToken cancellation)
    {
        await using var audit = Command(c, t, "INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@org,@school,@actor,@action,'security.UserAccount',@target,'success',@metadata);", ("@org", SqlDbType.UniqueIdentifier, org), ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@action", SqlDbType.VarChar, action), ("@target", SqlDbType.NVarChar, target.ToString()), ("@metadata", SqlDbType.NVarChar, JsonSerializer.Serialize(new
        {
            source = "admin-account-management"
        })));
        await audit.ExecuteNonQueryAsync(cancellation);
    }
}
