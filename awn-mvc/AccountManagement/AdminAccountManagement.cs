using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json;
using awn_mvc.Authentication;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;

namespace awn_mvc.AccountManagement;

// Departments: the admin departments of an admin account (migration 070). Required when an admin grant is
// created; null on an update keeps the current departments.
public sealed record AccountInput([Required, StringLength(100, MinimumLength = 2)] string Name,
    [Required, StringLength(50, MinimumLength = 3)] string Username, [Required] string Role, [Required] string Scope, string? Revision, Guid? GrantId,
    [MaxLength(10)] string[]? Departments = null);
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

    private static readonly string[] SystemDepartments = AccountRules.SystemDepartments;
    public static bool CanManage(AccountSession actor) => actor.OrganizationId is null && actor.SchoolId is null && actor.SqlRole is "admin";

    /// <summary>The system departments ('all', 'it', 'platform') the actor does not hold itself. An admin may not grant
    /// these nor manage an account that holds one; otherwise the IT department (users.manage) could create a platform
    /// admin, or reset the full admin's password, and take over every tenant. A full admin ('all') holds them all.</summary>
    public static async Task<string[]> ForbiddenSystemDepartmentsAsync(SqlConnection connection, SqlTransaction? transaction, AccountSession actor, CancellationToken cancellation)
    {
        var own = await SqlPermissionGate.DepartmentsAsync(connection, transaction, actor, cancellation);
        return own.Contains("all") ? [] : SystemDepartments.Where(d => !own.Contains(d)).ToArray();
    }

    public static async Task<bool> MayManageAsync(SqlConnection connection, SqlTransaction? transaction, AccountSession actor, Guid target, CancellationToken cancellation)
    {
        var forbidden = await ForbiddenSystemDepartmentsAsync(connection, transaction, actor, cancellation);
        if (forbidden.Length == 0)
            return true;
        await using var command = new SqlCommand("SELECT COUNT(*) FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId AND r.Code='admin' JOIN security.UserRoleDepartment d ON d.UserRoleId=ur.UserRoleId WHERE ur.UserId=@u AND ur.Status='active' AND d.DepartmentCode IN(SELECT value FROM OPENJSON(@codes));", connection, transaction);
        command.Parameters.Add("@u", SqlDbType.UniqueIdentifier).Value = target;
        command.Parameters.Add("@codes", SqlDbType.NVarChar, -1).Value = JsonSerializer.Serialize(forbidden);
        return Convert.ToInt32(await command.ExecuteScalarAsync(cancellation)) == 0;
    }
    private static async Task RequireMayManageAsync(SqlConnection connection, SqlTransaction transaction, AccountSession actor, Guid target, CancellationToken cancellation)
    {
        if (!await MayManageAsync(connection, transaction, actor, target, cancellation))
            throw new AccountProblem(403, "هذا الحساب يحمل قسمًا على مستوى المنظومة لا تملكه؛ يديره من يملك ذلك القسم أو المدير العام.");
    }

    // Checks the requested departments of an admin account: known codes, 'all' alone, and 'all' granted only by a full admin.
    private static async Task<string[]?> DepartmentsAsync(SqlConnection connection, SqlTransaction transaction, AccountSession actor, string[]? requested, CancellationToken cancellation)
    {
        if (requested is null)
            return null;
        var departments = requested.Select(d => (d ?? "").Trim()).Where(d => d.Length > 0).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();
        if (departments.Length == 0)
            throw new AccountProblem(400, "اختر قسمًا واحدًا على الأقل لحساب الآدمن.");
        if (departments.Contains("all") && departments.Length > 1)
            throw new AccountProblem(400, "«كل الأقسام» لا يُجمع مع قسم آخر.");
        await using (var known = Command(connection, transaction, "SELECT COUNT(*) FROM security.Department WHERE Code IN(SELECT value FROM OPENJSON(@codes));", ("@codes", SqlDbType.NVarChar, JsonSerializer.Serialize(departments))))
            if (Convert.ToInt32(await known.ExecuteScalarAsync(cancellation)) != departments.Length)
                throw new AccountProblem(400, "أحد الأقسام المختارة غير معروف.");
        var forbidden = await ForbiddenSystemDepartmentsAsync(connection, transaction, actor, cancellation);
        if (departments.Contains("all") && forbidden.Contains("all"))
            throw new AccountProblem(403, "منح «كل الأقسام» من صلاحية المدير العام فقط.");
        if (departments.Any(forbidden.Contains))
            throw new AccountProblem(403, "لا يمكنك منح قسم على مستوى المنظومة لا تملكه.");
        return departments;
    }
    private static async Task<string[]> GrantDepartmentsAsync(SqlConnection connection, SqlTransaction transaction, Guid grant, CancellationToken cancellation)
    {
        var current = new List<string>();
        await using var command = Command(connection, transaction, "SELECT DepartmentCode FROM security.UserRoleDepartment WITH(UPDLOCK,HOLDLOCK) WHERE UserRoleId=@grant ORDER BY DepartmentCode;", ("@grant", SqlDbType.UniqueIdentifier, grant));
        await using var reader = await command.ExecuteReaderAsync(cancellation);
        while (await reader.ReadAsync(cancellation))
            current.Add(reader.GetString(0));
        return current.Order(StringComparer.Ordinal).ToArray();
    }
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
        var departments = input.Role == "admin" ? await DepartmentsAsync(connection, transaction, actor, input.Departments, cancellation) : null;
        // IT, the platform and 'all' work across the system; the other departments belong to one school.
        if (departments is not null)
        {
            if (scope.School is null && departments.Any(d => !SystemDepartments.Contains(d)))
                throw new AccountProblem(400, "أقسام المدرسة تُربط بمدرسة واحدة؛ اختر المدرسة في نطاق الحساب.");
            if (scope.School is not null && departments.Any(SystemDepartments.Contains))
                throw new AccountProblem(400, "IT والمنصة و«كل الأقسام» على مستوى المنظومة؛ اختر نطاق «إدارة المنظومة» أو افصلها في حساب آخر.");
        }
        var target = id ?? Guid.NewGuid();
        Guid person = Guid.NewGuid();
        Guid grant = Guid.NewGuid();
        Guid? oldOrg = null, oldSchool = null;
        string? oldRole = null;
        if (id is Guid existing)
        {
            await RequireMayManageAsync(connection, transaction, actor, existing, cancellation);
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
            await using var assign = Command(connection, transaction, "DECLARE @grant TABLE(Id uniqueidentifier NOT NULL);INSERT security.UserRole(UserId,RoleId,OrganizationId,SchoolId,GrantedByUserId) OUTPUT INSERTED.UserRoleId INTO @grant SELECT @id,RoleId,@org,@school,@actor FROM security.Role WHERE Code=@role;SELECT Id FROM @grant;", ("@id", SqlDbType.UniqueIdentifier, target), ("@org", SqlDbType.UniqueIdentifier, scope.Organization), ("@school", SqlDbType.UniqueIdentifier, scope.School), ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@role", SqlDbType.VarChar, input.Role));
            if (await assign.ExecuteScalarAsync(cancellation) is not Guid created)
                throw new AccountProblem(409, "الدور المطلوب غير متوفر.");
            grant = created;
            if (input.Role == "admin" && departments is null)
                throw new AccountProblem(400, "اختر قسمًا واحدًا على الأقل لحساب الآدمن.");
        }
        // An admin works only in its departments (migration 070); a change ends the account's sessions.
        var departmentsChanged = false;
        if (departments is not null)
        {
            var current = await GrantDepartmentsAsync(connection, transaction, grant, cancellation);
            if (!current.SequenceEqual(departments, StringComparer.Ordinal))
            {
                if (target == actor.Id)
                    throw new AccountProblem(409, "لا يمكنك تغيير أقسام حسابك الحالي.");
                await using var sync = Command(connection, transaction, "DELETE security.UserRoleDepartment WHERE UserRoleId=@grant;INSERT security.UserRoleDepartment(UserRoleId,DepartmentCode,GrantedByUserId) SELECT @grant,value,@actor FROM OPENJSON(@codes);INSERT audit.AuditEvent(ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@actor,'users.departments','security.UserRole',CONVERT(nvarchar(100),@grant),'success',@metadata);",
                    ("@grant", SqlDbType.UniqueIdentifier, grant), ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@codes", SqlDbType.NVarChar, JsonSerializer.Serialize(departments)),
                    ("@metadata", SqlDbType.NVarChar, JsonSerializer.Serialize(new { source = "admin-account-management", user = target, from = current, to = departments })));
                await sync.ExecuteNonQueryAsync(cancellation);
                departmentsChanged = id is not null;
            }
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
        if (id is not null && (departmentsChanged || oldRole != input.Role || oldOrg != scope.Organization || oldSchool != scope.School))
            tickets.RevokeUser(target);
        return target;
    }

    /// <summary>
    /// Creates a parent account on a person who is already recorded (the guardian named on an admission),
    /// inside the caller's transaction, so the family is not entered a second time. Same rules as SaveAsync:
    /// the account manager or the admissions department of that school, unique username, temporary password to change at first sign-in.
    /// </summary>
    public async Task<(Guid UserId, string? TemporaryPassword)> CreateParentForPersonAsync(SqlConnection connection, SqlTransaction transaction, AccountSession actor, Guid organization, Guid school, Guid person, string username, CancellationToken cancellation)
    {
        username = username.Trim();
        var normalized = AccountRules.Normalize(username);
        if (username.Length < 3 || username.Length > 50 || normalized.Length > 120)
            throw new AccountProblem(400, "اسم دخول ولي الأمر بين 3 و50 حرفاً.");
        // The account manager may create it, and so may the admissions department for its own school (migration 070):
        // the account it creates is a parent of that school only. The caller has already checked admissions.manage
        // on this school; it is checked again here so this method stands on its own.
        var accountManager = CanManage(actor)
            && await SqlPermissionGate.AllowsAsync(connection, transaction, actor, "users.manage", cancellation)
            && await SqlPermissionGate.AllowsAsync(connection, transaction, actor, "security.roles.manage", cancellation);
        var admissions = actor.SqlRole == "admin" && (actor.SchoolId is null || actor.SchoolId == school)
            && await SqlPermissionGate.AllowsAsync(connection, transaction, actor, "admissions.manage", cancellation);
        if (!accountManager && !admissions)
            throw new AccountProblem(403, "إنشاء حساب ولي الأمر لقسم القبول في مدرسته أو لإدارة الحسابات.");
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
        await RequireMayManageAsync(connection, transaction, actor, id, cancellation);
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
        await RequireMayManageAsync(connection, transaction, actor, id, cancellation);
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
        // The reset answers the account's open password-help request (migration 073).
        await using (var close = Command(connection, transaction, "UPDATE security.PasswordHelpRequest SET Status='resolved',ClosedByUserId=@actor,ClosedAtUtc=SYSUTCDATETIME() WHERE UserId=@id AND Status='open';",
            ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@id", SqlDbType.UniqueIdentifier, id)))
            await close.ExecuteNonQueryAsync(cancellation);
        await transaction.CommitAsync(cancellation);
        tickets.RevokeUser(id);
        return temporary;
    }

    // Password help (migration 073). Someone who forgot their password asks from the sign-in page; IT confirms the
    // person and issues a temporary password with ResetPasswordAsync. There is no e-mail or SMS recovery.

    /// <summary>Anonymous. Files one open request for an active account and says nothing back: unknown, inactive and
    /// already-asked usernames end the same way. It changes nothing on the account and takes no account locks.</summary>
    public async Task RequestPasswordHelpAsync(string? username, CancellationToken cancellation)
    {
        if (string.IsNullOrWhiteSpace(username) || username.Length > 120)
            return;
        await using var connection = accounts.Connect();
        await connection.OpenAsync(cancellation);
        await using var command = new SqlCommand("""
            INSERT security.PasswordHelpRequest(UserId)
            SELECT u.UserId FROM security.UserAccount u
            WHERE u.NormalizedUsername=@name AND u.Status='active'
              AND NOT EXISTS(SELECT 1 FROM security.PasswordHelpRequest p WHERE p.UserId=u.UserId AND p.Status='open');
            """, connection);
        command.Parameters.Add("@name", SqlDbType.NVarChar, 256).Value = AccountRules.Normalize(username);
        try { await command.ExecuteNonQueryAsync(cancellation); }
        catch (SqlException e) when (e.Number is 2601 or 2627) { /* a second request at the same moment: one is enough */ }
    }

    /// <summary>Open requests for IT. A request only proves someone typed the username, so requests older than two
    /// weeks, or older than the account's last successful sign-in, are left out.</summary>
    public async Task<IReadOnlyList<object>> PasswordHelpRequestsAsync(AccountSession actor, CancellationToken cancellation)
    {
        RequireManager(actor);
        await using var connection = accounts.Connect();
        await connection.OpenAsync(cancellation);
        if (!await SqlPermissionGate.AllowsAsync(connection, null, actor, "users.manage", cancellation))
            throw new AccountProblem(403, "لا تملك صلاحية تعديل الحسابات.");
        await using var command = new SqlCommand("""
            SELECT TOP(100) h.PasswordHelpRequestId,h.RequestedAtUtc,u.UserId,u.Username,
                COALESCE(NULLIF(p.PreferredName,N''),NULLIF(CONCAT(p.GivenName,N' ',p.FamilyName),N' '),u.Username),
                (SELECT TOP(1) r.Code FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId
                 WHERE ur.UserId=u.UserId AND ur.Status='active' ORDER BY CASE r.Code WHEN 'admin' THEN 0 ELSE 1 END)
            FROM security.PasswordHelpRequest h
            JOIN security.UserAccount u ON u.UserId=h.UserId
            LEFT JOIN people.Person p ON p.PersonId=u.PersonId
            WHERE h.Status='open' AND u.Status='active' AND h.RequestedAtUtc>=DATEADD(day,-14,SYSUTCDATETIME())
              AND (u.LastSignInAtUtc IS NULL OR u.LastSignInAtUtc<h.RequestedAtUtc)
            ORDER BY h.RequestedAtUtc DESC;
            """, connection);
        var rows = new List<(Guid Id, DateTime At, Guid User, string Username, string Name, string? Role)>();
        await using (var reader = await command.ExecuteReaderAsync(cancellation))
            while (await reader.ReadAsync(cancellation))
                rows.Add((reader.GetGuid(0), reader.GetDateTime(1), reader.GetGuid(2), reader.GetString(3), reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5)));
        var result = new List<object>();
        foreach (var r in rows)
            result.Add(new { id = r.Id, requestedAt = DateTime.SpecifyKind(r.At, DateTimeKind.Utc), userId = r.User, username = r.Username, name = r.Name, role = r.Role,
                canReset = r.User != actor.Id && await MayManageAsync(connection, null, actor, r.User, cancellation) });
        return result;
    }

    /// <summary>IT closes a request without a reset, for example when the person could not be confirmed.</summary>
    public async Task DismissPasswordHelpAsync(AccountSession actor, Guid requestId, CancellationToken cancellation)
    {
        RequireManager(actor);
        await using var connection = accounts.Connect();
        await connection.OpenAsync(cancellation);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellation);
        if (!await SqlPermissionGate.AllowsAsync(connection, transaction, actor, "users.manage", cancellation))
            throw new AccountProblem(403, "لا تملك صلاحية تعديل الحسابات.");
        Guid user;
        await using (var find = Command(connection, transaction, "SELECT UserId FROM security.PasswordHelpRequest WITH(UPDLOCK) WHERE PasswordHelpRequestId=@r AND Status='open';", ("@r", SqlDbType.UniqueIdentifier, requestId)))
            user = await find.ExecuteScalarAsync(cancellation) is Guid found ? found : throw new AccountProblem(404, "الطلب غير موجود أو أُغلق.");
        await RequireMayManageAsync(connection, transaction, actor, user, cancellation);
        await using (var close = Command(connection, transaction, "UPDATE security.PasswordHelpRequest SET Status='dismissed',ClosedByUserId=@actor,ClosedAtUtc=SYSUTCDATETIME() WHERE PasswordHelpRequestId=@r AND Status='open';",
            ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@r", SqlDbType.UniqueIdentifier, requestId)))
            await close.ExecuteNonQueryAsync(cancellation);
        await AuditAsync(connection, transaction, actor, user, "users.password.help.dismissed", null, null, cancellation);
        await transaction.CommitAsync(cancellation);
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
