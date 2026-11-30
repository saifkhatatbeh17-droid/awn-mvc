using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.AspNetCore.Identity;

namespace awn_mvc.Authentication;

public sealed class SqlAccountStore(IConfiguration configuration, IPasswordHasher<Account> hasher)
{
    private static readonly Account Dummy = new(Guid.Empty, "", "", "", null, "disabled", 0, null);
    private readonly string dummyHash = hasher.HashPassword(Dummy, Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)));

    public SqlConnection Connect() => new(configuration.GetConnectionString("Awn")
        ?? throw new InvalidOperationException("Configure ConnectionStrings:Awn before starting connected mode."));

    private static Account ReadAccount(SqlDataReader reader) => new(reader.GetGuid(0), reader.GetString(1), reader.GetString(2),
        reader.IsDBNull(3) ? "" : reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetString(4),
        reader.GetString(5), reader.GetInt32(6), reader.IsDBNull(7) ? null : reader.GetDateTime(7), reader.GetBoolean(8));

    private const string AccountSelect = """
        SELECT u.UserId,u.Username,COALESCE(NULLIF(p.PreferredName,N''),NULLIF(CONCAT(p.GivenName,N' ',p.FamilyName),N' '),u.Username),
               u.CredentialHash,u.CredentialScheme,u.Status,u.FailedSignInCount,u.LockedUntilUtc,u.MustChangePassword
        FROM security.UserAccount u LEFT JOIN people.Person p ON p.PersonId=u.PersonId
        """;

    public async Task<AccountSession?> SignInAsync(string username, string password, CancellationToken cancellation)
    {
        var normalized = AccountRules.Normalize(username);
        if (normalized.Length > 120)
            return null;
        await using var connection = Connect();
        await connection.OpenAsync(cancellation);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        await using var command = new SqlCommand(AccountSelect.Replace("FROM security.UserAccount u", "FROM security.UserAccount u WITH(UPDLOCK,HOLDLOCK)") + " WHERE u.NormalizedUsername=@name;", connection, transaction);
        command.Parameters.Add("@name", SqlDbType.NVarChar, 120).Value = normalized;
        Account? account;
        await using (var reader = await command.ExecuteReaderAsync(cancellation))
            account = await reader.ReadAsync(cancellation) ? ReadAccount(reader) : null;

        var supported = account?.Scheme == AccountRules.Scheme && !string.IsNullOrEmpty(account.Hash);
        var verification = PasswordVerificationResult.Failed;
        try
        {
            verification = hasher.VerifyHashedPassword(account ?? Dummy, supported ? account!.Hash : dummyHash, password);
        }
        catch (FormatException) { /* Malformed stored credentials fail closed. */ }
        if (account is null || account.Status != "active" || account.LockedUntil > DateTime.UtcNow)
        {
            await transaction.RollbackAsync(cancellation);
            return null;
        }

        if (!supported || verification == PasswordVerificationResult.Failed)
        {
            await using var failed = new SqlCommand("""
                UPDATE security.UserAccount
                SET FailedSignInCount=CASE WHEN LockedUntilUtc<=SYSUTCDATETIME() THEN 1 ELSE FailedSignInCount+1 END,
                    LockedUntilUtc=CASE WHEN (CASE WHEN LockedUntilUtc<=SYSUTCDATETIME() THEN 1 ELSE FailedSignInCount+1 END)>=5
                                        THEN DATEADD(minute,15,SYSUTCDATETIME()) ELSE NULL END
                WHERE UserId=@id;
                """, connection, transaction);
            failed.Parameters.Add("@id", SqlDbType.UniqueIdentifier).Value = account.Id;
            await failed.ExecuteNonQueryAsync(cancellation);
            await transaction.CommitAsync(cancellation);
            return null;
        }

        var session = await ReadGrantAsync(connection, transaction, account, null, cancellation);
        if (session is null)
        {
            await transaction.RollbackAsync(cancellation);
            return null;
        }
        var updatedHash = verification == PasswordVerificationResult.SuccessRehashNeeded ? hasher.HashPassword(account, password) : account.Hash;
        await using var success = new SqlCommand("""
            UPDATE security.UserAccount SET FailedSignInCount=0,LockedUntilUtc=NULL,LastSignInAtUtc=SYSUTCDATETIME(),CredentialHash=@hash
            WHERE UserId=@id;
            """, connection, transaction);
        success.Parameters.Add("@id", SqlDbType.UniqueIdentifier).Value = account.Id;
        success.Parameters.Add("@hash", SqlDbType.NVarChar, 500).Value = updatedHash;
        await success.ExecuteNonQueryAsync(cancellation);
        await transaction.CommitAsync(cancellation);
        return session with
        {
            Stamp = AccountRules.Stamp(updatedHash)
        };
    }

    public async Task<AccountSession?> RefreshAsync(Guid userId, Guid grantId, CancellationToken cancellation)
    {
        await using var connection = Connect();
        await connection.OpenAsync(cancellation);
        await using var command = new SqlCommand(AccountSelect + " WHERE u.UserId=@id AND u.Status='active' AND (u.LockedUntilUtc IS NULL OR u.LockedUntilUtc<=SYSUTCDATETIME());", connection);
        command.Parameters.Add("@id", SqlDbType.UniqueIdentifier).Value = userId;
        Account? account;
        await using (var reader = await command.ExecuteReaderAsync(cancellation))
            account = await reader.ReadAsync(cancellation) ? ReadAccount(reader) : null;
        return account is null || account.Scheme != AccountRules.Scheme || account.Hash.Length == 0 ? null
            : await ReadGrantAsync(connection, null, account, grantId, cancellation);
    }

    /// <summary>Verifies the current password, stores the new one and clears the first-sign-in flag.
    /// Returns null on success, otherwise an Arabic message for the user.</summary>
    public async Task<string?> ChangePasswordAsync(Guid userId, string currentPassword, string newPassword, CancellationToken cancellation)
    {
        await using var connection = Connect();
        await connection.OpenAsync(cancellation);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        await using var command = new SqlCommand(AccountSelect.Replace("FROM security.UserAccount u", "FROM security.UserAccount u WITH(UPDLOCK,HOLDLOCK)") + " WHERE u.UserId=@id;", connection, transaction);
        command.Parameters.Add("@id", SqlDbType.UniqueIdentifier).Value = userId;
        Account? account;
        await using (var reader = await command.ExecuteReaderAsync(cancellation))
            account = await reader.ReadAsync(cancellation) ? ReadAccount(reader) : null;
        if (account is null || account.Status != "active" || account.Scheme != AccountRules.Scheme || account.Hash.Length == 0)
            return "الحساب غير متاح لتغيير كلمة المرور.";
        var verification = PasswordVerificationResult.Failed;
        try { verification = hasher.VerifyHashedPassword(account, account.Hash, currentPassword); }
        catch (FormatException) { /* Malformed stored credentials fail closed. */ }
        if (verification == PasswordVerificationResult.Failed)
        {
            await transaction.RollbackAsync(cancellation);
            return "كلمة المرور الحالية غير صحيحة.";
        }
        if (newPassword == currentPassword)
            return "اختر كلمة مرور مختلفة عن الحالية.";
        if (PasswordRules.Problem(newPassword, account.Username) is string problem)
            return problem;
        await using var update = new SqlCommand("""
            UPDATE security.UserAccount SET CredentialHash=@hash,MustChangePassword=0,PasswordChangedAtUtc=SYSUTCDATETIME(),FailedSignInCount=0,LockedUntilUtc=NULL WHERE UserId=@id;
            INSERT audit.AuditEvent(ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@id,'users.password.change','security.UserAccount',@id,'success',N'{"source":"self-service"}');
            """, connection, transaction);
        update.Parameters.Add("@id", SqlDbType.UniqueIdentifier).Value = userId;
        update.Parameters.Add("@hash", SqlDbType.NVarChar, 500).Value = hasher.HashPassword(account, newPassword);
        await update.ExecuteNonQueryAsync(cancellation);
        await transaction.CommitAsync(cancellation);
        return null;
    }

    private static async Task<AccountSession?> ReadGrantAsync(SqlConnection connection, SqlTransaction? transaction, Account account, Guid? grantId, CancellationToken cancellation)
    {
        await using var command = new SqlCommand("""
            SELECT TOP(1000) ur.UserRoleId,r.Code,ur.OrganizationId,ur.SchoolId,o.Name,s.Name,s.TimeZoneId
            FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId
            LEFT JOIN core.Organization o ON o.OrganizationId=ur.OrganizationId
            LEFT JOIN core.School s ON s.SchoolId=ur.SchoolId
            WHERE ur.UserId=@id AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME()
              AND (ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())
              AND (o.OrganizationId IS NULL OR o.Status='active') AND (s.SchoolId IS NULL OR s.Status='active')
              AND (@grant IS NULL OR ur.UserRoleId=@grant)
              AND (ur.SchoolId IS NULL OR EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=ur.UserId AND m.SchoolId=ur.SchoolId AND m.MemberType=r.Code AND m.Status='active'))
              AND r.Code IN ('admin','principal','supervisor','teacher','student','parent')
            ORDER BY CASE r.Code WHEN 'admin' THEN 1 WHEN 'principal' THEN 2
                     WHEN 'supervisor' THEN 3 WHEN 'teacher' THEN 4 WHEN 'student' THEN 5 ELSE 6 END,ur.UserRoleId;
            """, connection, transaction);
        command.Parameters.Add("@id", SqlDbType.UniqueIdentifier).Value = account.Id;
        command.Parameters.Add("@grant", SqlDbType.UniqueIdentifier).Value = (object?)grantId ?? DBNull.Value;
        var candidates = new List<(AccountSession Session, string? Zone)>();
        await using (var reader = await command.ExecuteReaderAsync(cancellation))
        {
            while (await reader.ReadAsync(cancellation))
                candidates.Add((new(account.Id, account.Username, account.Name, AccountRules.UiRole(reader.GetString(1))!, reader.GetString(1), reader.GetGuid(0),
                reader.IsDBNull(2) ? null : reader.GetGuid(2), reader.IsDBNull(3) ? null : reader.GetGuid(3), reader.IsDBNull(4) ? null : reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5), AccountRules.Stamp(account.Hash), account.MustChangePassword), reader.IsDBNull(6) ? null : reader.GetString(6)));
        }
        foreach (var candidate in candidates)
        {
            var session = candidate.Session;
            // An admin is system-wide, or works in one school's departments (migration 070): never organization-only.
            if (session.SqlRole is "admin")
            {
                if ((session.OrganizationId is null) != (session.SchoolId is null))
                    continue;
            }
            else if (session.SchoolId is null || session.OrganizationId is null)
                continue;
            if (session.SchoolId is Guid school)
            {
                if (candidate.Zone is null || !AccountRules.TrySchoolToday(candidate.Zone, out var today))
                    continue;
                await using var membership = new SqlCommand("SELECT COUNT(*) FROM security.SchoolMembership WHERE UserId=@u AND SchoolId=@s AND MemberType=@role AND Status='active' AND ValidFrom<=@today AND(ValidTo IS NULL OR ValidTo>=@today);", connection, transaction);
                membership.Parameters.Add("@u", SqlDbType.UniqueIdentifier).Value = account.Id;
                membership.Parameters.Add("@s", SqlDbType.UniqueIdentifier).Value = school;
                membership.Parameters.Add("@role", SqlDbType.VarChar, 30).Value = session.SqlRole;
                membership.Parameters.Add("@today", SqlDbType.Date).Value = today.ToDateTime(TimeOnly.MinValue);
                if (Convert.ToInt32(await membership.ExecuteScalarAsync(cancellation)) == 0)
                    continue;
            }
            if (session.OrganizationId is Guid organization)
            {
                await using var license = new SqlCommand("core.AssertOrganizationLicense", connection, transaction) { CommandType = CommandType.StoredProcedure };
                license.Parameters.Add("@OrganizationId", SqlDbType.UniqueIdentifier).Value = organization;
                try
                {
                    await license.ExecuteNonQueryAsync(cancellation);
                }
                catch (SqlException e) when (e.Number == 52410) { continue; }
            }
            var departments = new List<string>();
            if (session.SqlRole is "admin")
            {
                await using var assigned = new SqlCommand("SELECT DepartmentCode FROM security.UserRoleDepartment WHERE UserRoleId=@grant ORDER BY DepartmentCode;", connection, transaction);
                assigned.Parameters.Add("@grant", SqlDbType.UniqueIdentifier).Value = session.GrantId;
                await using var reader = await assigned.ExecuteReaderAsync(cancellation);
                while (await reader.ReadAsync(cancellation))
                    departments.Add(reader.GetString(0));
            }
            // An admin grant needs departments that fit its scope (migration 070): a system-wide grant holds only
            // IT, the platform or 'all', a school grant only school departments. Anything else, such as an older
            // school admin grant that the migration gave 'all', does not sign in.
            if (session.SqlRole is "admin" && (departments.Count == 0
                || departments.Any(d => AccountRules.SystemDepartments.Contains(d)) != (session.SchoolId is null)
                || departments.Any(d => AccountRules.SystemDepartments.Contains(d)) != departments.All(d => AccountRules.SystemDepartments.Contains(d))))
                continue;
            return session with { TimeZone = candidate.Zone, Departments = departments };
        }
        return null;
    }
}
