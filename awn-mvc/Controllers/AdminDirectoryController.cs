using System.Data;
using awn_mvc.AccountManagement;
using awn_mvc.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/admin/users"), Authorize(Roles = "admin")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AdminDirectoryController(SqlAccountStore accounts) : ControllerBase
{
    // The table pages on the client; this only guards the response size. The real total is always
    // returned, so a capped list is reported as truncated instead of silently looking complete.
    private const int MaxAccounts = 20000;

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken cancellation)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession actor)
            return Unauthorized();
        var global = actor.OrganizationId is null && actor.SchoolId is null && actor.SqlRole is "admin";
        if (!global && actor.OrganizationId is null)
            return Forbid();
        try
        {
            await using var connection = accounts.Connect();
            await connection.OpenAsync(cancellation);
            if (!await SqlPermissionGate.AllowsAsync(connection, null, actor, "users.read", cancellation))
                return Forbid();
            await using var command = new SqlCommand("""
                SELECT TOP(@cap) u.UserId,u.Username,
                    COALESCE(NULLIF(p.PreferredName,N''),NULLIF(CONCAT(p.GivenName,N' ',p.FamilyName),N' '),u.Username),
                    g.Code,g.OrganizationName,u.RowVersion,g.UserRoleId,g.OrganizationId,g.SchoolId,
                    CONVERT(bit,CASE WHEN u.Status='active' AND (u.LockedUntilUtc IS NULL OR u.LockedUntilUtc<=SYSUTCDATETIME()) THEN 1 ELSE 0 END),
                    (SELECT STRING_AGG(d.DepartmentCode,',') FROM security.UserRoleDepartment d WHERE d.UserRoleId=g.UserRoleId AND g.Code='admin'),
                    COUNT(*) OVER()
                FROM security.UserAccount u
                LEFT JOIN people.Person p ON p.PersonId=u.PersonId
                OUTER APPLY (
                    SELECT TOP(1) r.Code,o.Name AS OrganizationName,ur.UserRoleId,ur.OrganizationId,ur.SchoolId
                    FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId
                    LEFT JOIN core.Organization o ON o.OrganizationId=ur.OrganizationId
                    WHERE ur.UserId=u.UserId AND r.Code IN ('admin','principal','supervisor','teacher','student','parent') AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME()
                      AND (ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())
                      AND (@global=1 OR (ur.OrganizationId=@organization AND (@school IS NULL OR ur.SchoolId=@school)))
                    ORDER BY CASE r.Code WHEN 'admin' THEN 0 ELSE 1 END,ur.UserRoleId
                )g
                WHERE g.Code IS NOT NULL
                ORDER BY u.CreatedAtUtc DESC,u.UserId;
                """, connection);
            command.Parameters.Add("@global", SqlDbType.Bit).Value = global;
            command.Parameters.Add("@cap", SqlDbType.Int).Value = MaxAccounts;
            command.Parameters.Add("@organization", SqlDbType.UniqueIdentifier).Value = (object?)actor.OrganizationId ?? DBNull.Value;
            command.Parameters.Add("@school", SqlDbType.UniqueIdentifier).Value = (object?)actor.SchoolId ?? DBNull.Value;
            var items = new List<object>();
            var total = 0;
            await using var reader = await command.ExecuteReaderAsync(cancellation);
            while (await reader.ReadAsync(cancellation))
            {
                total = reader.GetInt32(11);
                items.Add(new
                {
                    id = reader.GetGuid(0),
                    username = reader.GetString(1),
                    name = reader.GetString(2),
                    role = reader.IsDBNull(3) ? "unassigned" : AccountRules.UiRole(reader.GetString(3)) ?? reader.GetString(3),
                    organization = reader.IsDBNull(4) ? null : reader.GetString(4),
                    revision = Convert.ToBase64String(reader.GetFieldValue<byte[]>(5)),
                    grantId = reader.IsDBNull(6) ? (Guid?)null : reader.GetGuid(6),
                    scope = !reader.IsDBNull(8) ? "school:" + reader.GetGuid(8) : !reader.IsDBNull(7) ? "org:" + reader.GetGuid(7) : "global",
                    canEdit = global && !reader.IsDBNull(3),
                    isActive = reader.GetBoolean(9),
                    // The departments of an admin account (migration 070); empty for other roles.
                    departments = reader.IsDBNull(10) ? [] : reader.GetString(10).Split(',')
                });
            }
            return Ok(new
            {
                success = true,
                data = new
                {
                    items,
                    limit = MaxAccounts,
                    total,
                    truncated = total > items.Count,
                    canManage = global
                }
            });
        }
        catch (SqlException) { return StatusCode(503, new { success = false, message = "تعذر تحميل الحسابات. حاول مرة أخرى." }); }
    }
}
