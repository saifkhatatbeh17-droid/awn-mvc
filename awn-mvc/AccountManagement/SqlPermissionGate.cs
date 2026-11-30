using System.Data;
using awn_mvc.Authentication;
using Microsoft.Data.SqlClient;

namespace awn_mvc.AccountManagement;

public static class SqlPermissionGate
{
    public static async Task<bool> AllowsAsync(SqlConnection connection, SqlTransaction? transaction, AccountSession actor, string permission, CancellationToken cancellation)
        => (await AllowedAsync(connection, transaction, actor, [permission], cancellation)).Contains(permission);

    /// <summary>The departments an admin grant works in (migration 070); 'all' is the unrestricted admin.
    /// Other roles have none. Permissions are still decided by AllowedAsync; this only says where a page belongs.</summary>
    public static async Task<HashSet<string>> DepartmentsAsync(SqlConnection connection, SqlTransaction? transaction, AccountSession actor, CancellationToken cancellation)
    {
        var departments = new HashSet<string>(StringComparer.Ordinal);
        if (actor.SqlRole != "admin")
            return departments;
        await using var command = new SqlCommand("SELECT DepartmentCode FROM security.UserRoleDepartment WHERE UserRoleId=@grant;", connection, transaction);
        command.Parameters.Add("@grant", SqlDbType.UniqueIdentifier).Value = actor.GrantId;
        await using var reader = await command.ExecuteReaderAsync(cancellation);
        while (await reader.ReadAsync(cancellation))
            departments.Add(reader.GetString(0));
        return departments;
    }

    // Checks several permission codes in one round trip and returns the allowed ones.
    public static async Task<HashSet<string>> AllowedAsync(SqlConnection connection, SqlTransaction? transaction, AccountSession actor, IReadOnlyCollection<string> permissions, CancellationToken cancellation)
    {
        var allowed = new HashSet<string>(StringComparer.Ordinal);
        if (permissions.Count == 0)
            return allowed;
        var schoolToday = DateOnly.FromDateTime(DateTime.UtcNow);
        if (actor.SchoolId is Guid school)
        {
            await using var zone = new SqlCommand("SELECT TimeZoneId FROM core.School WHERE SchoolId=@s;", connection, transaction);
            zone.Parameters.Add("@s", SqlDbType.UniqueIdentifier).Value = school;
            if (await zone.ExecuteScalarAsync(cancellation) is not string zoneId || !AccountRules.TrySchoolToday(zoneId, out schoolToday))
                return allowed;
        }
        await using var command = new SqlCommand("""
            SELECT DISTINCT CONVERT(varchar(120),j.value) FROM security.Permission p JOIN OPENJSON(@permissions) j ON j.value=p.Code
            WHERE EXISTS(
                SELECT 1 FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId
                JOIN security.Role r ON r.RoleId=ur.RoleId
                WHERE ur.UserRoleId=@grant AND ur.UserId=@actor AND r.Code=@role AND u.Status='active'
                AND (u.LockedUntilUtc IS NULL OR u.LockedUntilUtc<=SYSUTCDATETIME())
                AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND (ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())
                AND (ur.OrganizationId=@org OR (ur.OrganizationId IS NULL AND @org IS NULL))
                AND (ur.SchoolId=@school OR (ur.SchoolId IS NULL AND @school IS NULL))
                AND (ur.SchoolId IS NULL OR EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=ur.UserId AND m.SchoolId=ur.SchoolId AND m.MemberType=r.Code AND m.Status='active' AND m.ValidFrom<=@today AND(m.ValidTo IS NULL OR m.ValidTo>=@today)))
                AND ((EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=ur.RoleId AND rp.PermissionId=p.PermissionId)
                        -- An admin grant works only in its departments (migration 070); 'all' is the unrestricted admin.
                        AND (r.Code<>'admin' OR EXISTS(SELECT 1 FROM security.UserRoleDepartment d WHERE d.UserRoleId=ur.UserRoleId
                            AND (d.DepartmentCode='all' OR EXISTS(SELECT 1 FROM security.DepartmentPermission dp WHERE dp.DepartmentCode=d.DepartmentCode AND dp.PermissionId=p.PermissionId)))))
                    OR EXISTS(SELECT 1 FROM security.RolePermissionScope ps WHERE ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=p.PermissionId AND ps.Effect='allow' AND ps.ValidFrom<=SYSUTCDATETIME() AND (ps.ValidTo IS NULL OR ps.ValidTo>SYSUTCDATETIME())))
                AND NOT EXISTS(SELECT 1 FROM security.RolePermissionScope ps WHERE ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=p.PermissionId AND ps.Effect='deny' AND ps.ValidFrom<=SYSUTCDATETIME() AND (ps.ValidTo IS NULL OR ps.ValidTo>SYSUTCDATETIME()))
            );
            """, connection, transaction);
        command.Parameters.Add("@permissions", SqlDbType.NVarChar, -1).Value = System.Text.Json.JsonSerializer.Serialize(permissions);
        command.Parameters.Add("@grant", SqlDbType.UniqueIdentifier).Value = actor.GrantId;
        command.Parameters.Add("@actor", SqlDbType.UniqueIdentifier).Value = actor.Id;
        command.Parameters.Add("@role", SqlDbType.VarChar, 60).Value = actor.SqlRole;
        command.Parameters.Add("@org", SqlDbType.UniqueIdentifier).Value = (object?)actor.OrganizationId ?? DBNull.Value;
        command.Parameters.Add("@school", SqlDbType.UniqueIdentifier).Value = (object?)actor.SchoolId ?? DBNull.Value;
        command.Parameters.Add("@today", SqlDbType.Date).Value = schoolToday.ToDateTime(TimeOnly.MinValue);
        await using var reader = await command.ExecuteReaderAsync(cancellation);
        while (await reader.ReadAsync(cancellation))
            allowed.Add(reader.GetString(0));
        return allowed;
    }
}
