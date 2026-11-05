using System.Data;
using awn_mvc.Authentication;
using Microsoft.Data.SqlClient;

namespace awn_mvc.AccountManagement;

public static class SqlPermissionGate
{
    public static async Task<bool> AllowsAsync(SqlConnection connection, SqlTransaction? transaction, AccountSession actor, string permission, CancellationToken cancellation)
    {
        if (actor.SqlRole is "admin" or "platform_owner" && permission is not ("users.read" or "users.manage" or "security.roles.manage" or "school.read" or "audit.read" or "workspace.read" or "platform.manage" or "tenancy.read" or "tenancy.manage" or "school.manage"))
            return false;
        var schoolToday = DateOnly.FromDateTime(DateTime.UtcNow);
        if (actor.SchoolId is Guid school)
        {
            await using var zone = new SqlCommand("SELECT TimeZoneId FROM core.School WHERE SchoolId=@s;", connection, transaction);
            zone.Parameters.Add("@s", SqlDbType.UniqueIdentifier).Value = school;
            if (await zone.ExecuteScalarAsync(cancellation) is not string zoneId || !AccountRules.TrySchoolToday(zoneId, out schoolToday))
                return false;
        }
        await using var command = new SqlCommand("""
            SELECT CONVERT(bit,CASE WHEN EXISTS(
                SELECT 1 FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId
                JOIN security.Role r ON r.RoleId=ur.RoleId JOIN security.Permission p ON p.Code=@permission
                WHERE ur.UserRoleId=@grant AND ur.UserId=@actor AND r.Code=@role AND u.Status='active'
                AND (u.LockedUntilUtc IS NULL OR u.LockedUntilUtc<=SYSUTCDATETIME())
                AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND (ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())
                AND (ur.OrganizationId=@org OR (ur.OrganizationId IS NULL AND @org IS NULL))
                AND (ur.SchoolId=@school OR (ur.SchoolId IS NULL AND @school IS NULL))
                AND (ur.SchoolId IS NULL OR EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=ur.UserId AND m.SchoolId=ur.SchoolId AND m.MemberType=r.Code AND m.Status='active' AND m.ValidFrom<=@today AND(m.ValidTo IS NULL OR m.ValidTo>=@today)))
                AND (EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=ur.RoleId AND rp.PermissionId=p.PermissionId)
                    OR EXISTS(SELECT 1 FROM security.RolePermissionScope ps WHERE ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=p.PermissionId AND ps.Effect='allow' AND ps.ValidFrom<=SYSUTCDATETIME() AND (ps.ValidTo IS NULL OR ps.ValidTo>SYSUTCDATETIME())))
                AND NOT EXISTS(SELECT 1 FROM security.RolePermissionScope ps WHERE ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=p.PermissionId AND ps.Effect='deny' AND ps.ValidFrom<=SYSUTCDATETIME() AND (ps.ValidTo IS NULL OR ps.ValidTo>SYSUTCDATETIME()))
            )THEN 1 ELSE 0 END);
            """, connection, transaction);
        command.Parameters.Add("@permission", SqlDbType.VarChar, 120).Value = permission;
        command.Parameters.Add("@grant", SqlDbType.UniqueIdentifier).Value = actor.GrantId;
        command.Parameters.Add("@actor", SqlDbType.UniqueIdentifier).Value = actor.Id;
        command.Parameters.Add("@role", SqlDbType.VarChar, 60).Value = actor.SqlRole;
        command.Parameters.Add("@org", SqlDbType.UniqueIdentifier).Value = (object?)actor.OrganizationId ?? DBNull.Value;
        command.Parameters.Add("@school", SqlDbType.UniqueIdentifier).Value = (object?)actor.SchoolId ?? DBNull.Value;
        command.Parameters.Add("@today", SqlDbType.Date).Value = schoolToday.ToDateTime(TimeOnly.MinValue);
        return (bool)(await command.ExecuteScalarAsync(cancellation))!;
    }
}
