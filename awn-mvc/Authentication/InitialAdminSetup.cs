using System.Data;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Authentication;

public static class InitialAdminSetup
{
    // Local CLI only. Not an HTTP endpoint; refuses to add a bootstrap account once any account exists.
    public static async Task RunAsync(IServiceProvider services, string username)
    {
        username = username.Trim();
        if (username.Length is < 3 or > 120 || AccountRules.Normalize(username).Length > 120)
            throw new ArgumentException("Invalid initial admin username.");
        var store = services.GetRequiredService<SqlAccountStore>();
        var hasher = services.GetRequiredService<IPasswordHasher<Account>>();
        var password = Convert.ToBase64String(RandomNumberGenerator.GetBytes(24));
        var account = new Account(Guid.NewGuid(), username, username, "", AccountRules.Scheme, "active", 0, null);
        var hash = hasher.HashPassword(account, password);
        await using var connection = store.Connect();
        await connection.OpenAsync();
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable);
        await using var command = new SqlCommand("""
            IF EXISTS(SELECT 1 FROM security.UserAccount WITH(UPDLOCK,HOLDLOCK)) THROW 52500,'Initial account setup requires an empty UserAccount table.',1;
            INSERT security.UserAccount(UserId,Username,NormalizedUsername,CredentialHash,CredentialScheme,Status,MustChangePassword)
                VALUES(@id,@username,@normalized,@hash,@scheme,'active',1);
            DECLARE @grant TABLE(Id uniqueidentifier NOT NULL);
            INSERT security.UserRole(UserId,RoleId) OUTPUT INSERTED.UserRoleId INTO @grant
                SELECT @id,RoleId FROM security.Role WHERE Code='admin';
            IF @@ROWCOUNT<>1 THROW 52501,'Expected the existing admin reference role.',1;
            -- The first admin is the unrestricted admin of every department (migration 070).
            INSERT security.UserRoleDepartment(UserRoleId,DepartmentCode) SELECT Id,'all' FROM @grant;
            """, connection, transaction);
        command.Parameters.Add("@id", SqlDbType.UniqueIdentifier).Value = account.Id;
        command.Parameters.Add("@username", SqlDbType.NVarChar, 120).Value = username;
        command.Parameters.Add("@normalized", SqlDbType.NVarChar, 120).Value = AccountRules.Normalize(username);
        command.Parameters.Add("@hash", SqlDbType.NVarChar, 500).Value = hash;
        command.Parameters.Add("@scheme", SqlDbType.NVarChar, 80).Value = AccountRules.Scheme;
        await command.ExecuteNonQueryAsync();
        var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Awn", "Setup");
        Directory.CreateDirectory(folder);
        var file = Path.Combine(folder, "initial-admin-" + account.Id.ToString("N") + ".txt");
        await File.WriteAllTextAsync(file, $"Username: {username}\nPassword: {password}\nSign in on this installation's own address and change the password at first sign-in.\nKeep this file private. It is outside the repository.\n");
        try
        {
            await transaction.CommitAsync();
        }
        catch { File.Delete(file); throw; }
        Console.WriteLine("Initial admin created. Private credential file: " + file);
    }
}
