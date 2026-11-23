using System.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Authentication;

public static class SetAccountPasswords
{
    public static async Task RunAsync(IServiceProvider services)
    {
        var password = Environment.GetEnvironmentVariable("AWN_ACCOUNT_PASSWORD");
        Environment.SetEnvironmentVariable("AWN_ACCOUNT_PASSWORD", null);
        if (string.IsNullOrEmpty(password) || password.Length < 12)
            throw new InvalidOperationException("Supply a password of at least 12 characters via AWN_ACCOUNT_PASSWORD.");
        var store = services.GetRequiredService<SqlAccountStore>();
        // One shared password is acceptable only for local QA. Anywhere else every account must replace it at next sign-in.
        var mustChange = !services.GetRequiredService<IWebHostEnvironment>().IsDevelopment();
        var hasher = services.GetRequiredService<IPasswordHasher<Account>>();
        await using var connection = store.Connect();
        await connection.OpenAsync();
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable);
        var users = new List<(Guid Id, string Username)>();
        await using (var command = new SqlCommand("SELECT UserId,Username FROM security.UserAccount WITH(UPDLOCK,HOLDLOCK);", connection, transaction))
        await using (var reader = await command.ExecuteReaderAsync())
        while (await reader.ReadAsync())
            users.Add((reader.GetGuid(0), reader.GetString(1)));
        foreach (var user in users)
        {
            var account = new Account(user.Id, user.Username, user.Username, "", AccountRules.Scheme, "active", 0, null);
            await using var update = new SqlCommand("UPDATE security.UserAccount SET CredentialHash=@hash,CredentialScheme=@scheme,FailedSignInCount=0,LockedUntilUtc=NULL,MustChangePassword=@must WHERE UserId=@id;", connection, transaction);
            update.Parameters.Add("@id", SqlDbType.UniqueIdentifier).Value = user.Id;
            update.Parameters.Add("@hash", SqlDbType.NVarChar, 500).Value = hasher.HashPassword(account, password);
            update.Parameters.Add("@scheme", SqlDbType.NVarChar, 80).Value = AccountRules.Scheme;
            update.Parameters.Add("@must", SqlDbType.Bit).Value = mustChange;
            await update.ExecuteNonQueryAsync();
            await using var audit = new SqlCommand("INSERT audit.AuditEvent(ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES('users.password.set','security.UserAccount',@target,'success',N'{\"source\":\"local-password-setup\"}');", connection, transaction);
            audit.Parameters.Add("@target", SqlDbType.NVarChar, 100).Value = user.Id.ToString();
            await audit.ExecuteNonQueryAsync();
        }
        await transaction.CommitAsync();
        Console.WriteLine($"Updated credential hashes for {users.Count} existing accounts. Roles and account status preserved.");
    }
}
