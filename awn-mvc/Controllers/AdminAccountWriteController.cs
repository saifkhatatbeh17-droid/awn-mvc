using System.Data;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/admin/users"), Authorize(Roles = "admin"), AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AdminAccountWriteController(AdminAccountManagement management, SqlAccountStore accounts) : ControllerBase
{
    private AccountSession? Actor => HttpContext.Items[typeof(AccountSession)] as AccountSession;
    private async Task<IActionResult> Execute(Func<AccountSession, Task<IActionResult>> action)
    {
        if (Actor is not AccountSession actor)
            return Unauthorized();
        try
        {
            return await action(actor);
        }
        catch (AccountProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) when (e.Number is 2601 or 2627) { return Conflict(new { success = false, message = "اسم الدخول أو الإسناد موجود بالفعل. حدّث القائمة." }); }
        catch (SqlException e) when (e.Number == 52410) { return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." }); }
        catch (SqlException e) when (e.Number == 1205) { return Conflict(new { success = false, message = "تعارضت العملية مع تعديل آخر. حدّث القائمة وأعد المحاولة." }); }
        catch (SqlException) { return StatusCode(503, new { success = false, message = "تعذر حفظ الحساب الآن. لم تُعتمد العملية." }); }
    }
    [HttpPost]
    public Task<IActionResult> Create(AccountInput input, CancellationToken cancellation) => Execute(async actor =>
    {
        var id = await management.SaveAsync(actor, null, input, cancellation);
        return StatusCode(201, new
        {
            success = true,
            data = new
            {
                user = new
                {
                    id
                },
                // Shown once to the administrator; it is never stored in plain text.
                temporaryPassword = management.IssuedTemporaryPassword
            }
        });
    });
    [HttpPatch("{id:guid}")]
    public Task<IActionResult> Update(Guid id, AccountInput input, CancellationToken cancellation) => Execute(async actor =>
    {
        await management.SaveAsync(actor, id, input, cancellation);
        return Ok(new
        {
            success = true,
            data = new
            {
                user = new
                {
                    id
                }
            }
        });
    });
    // Password help requests filed from the sign-in page (migration 073).
    [HttpGet("password-help")]
    public Task<IActionResult> PasswordHelp(CancellationToken cancellation) => Execute(async actor =>
        Ok(new { success = true, data = new { records = await management.PasswordHelpRequestsAsync(actor, cancellation) } }));
    [HttpPost("password-help/{requestId:guid}/dismiss")]
    public Task<IActionResult> DismissPasswordHelp(Guid requestId, CancellationToken cancellation) => Execute(async actor =>
    {
        await management.DismissPasswordHelpAsync(actor, requestId, cancellation);
        return Ok(new { success = true, data = new { id = requestId } });
    });
    [HttpPost("{id:guid}/password-reset")]
    public Task<IActionResult> ResetPassword(Guid id, CancellationToken cancellation) => Execute(async actor =>
    {
        var temporaryPassword = await management.ResetPasswordAsync(actor, id, cancellation);
        return Ok(new { success = true, data = new { id, temporaryPassword } });
    });
    [HttpPatch("{id:guid}/status")]
    public Task<IActionResult> Status(Guid id, AccountStatusInput input, CancellationToken cancellation) => Execute(async actor =>
    {
        await management.StatusAsync(actor, id, input, cancellation);
        return Ok(new
        {
            success = true,
            data = new
            {
                id,
                input.IsActive
            }
        });
    });
    [HttpGet("options")]
    public Task<IActionResult> Options(CancellationToken cancellation) => Execute(async actor =>
    {
        var canManage = AdminAccountManagement.CanManage(actor);
        var scopes = new List<object>();
        if (!canManage)
            return Ok(new
            {
                success = true,
                data = new
                {
                    canManage,
                    scopes
                }
            });
        scopes.Add(new
        {
            value = "global",
            label = "إدارة المنظومة — آدمن فقط"
        });
        await using var connection = accounts.Connect();
        await connection.OpenAsync(cancellation);
        if (!await SqlPermissionGate.AllowsAsync(connection, null, actor, "users.manage", cancellation))
            return Forbid();
        await using var command = new SqlCommand("""
            SELECT 'org:'+CONVERT(varchar(36),OrganizationId),Name FROM core.Organization WHERE Status='active'
            UNION ALL SELECT 'school:'+CONVERT(varchar(36),s.SchoolId),CONCAT(o.Name,N' / ',s.Name)
            FROM core.School s JOIN core.Organization o ON o.OrganizationId=s.OrganizationId WHERE s.Status='active' AND o.Status='active';
            """, connection);
        await using (var reader = await command.ExecuteReaderAsync(cancellation))
            while (await reader.ReadAsync(cancellation))
                scopes.Add(new
                {
                    value = reader.GetString(0).ToLowerInvariant(),
                    label = reader.GetString(1)
                });
        // Admin departments (migration 070). A system department ('all', 'it', 'platform') is offered only to an admin who holds it.
        var forbidden = await AdminAccountManagement.ForbiddenSystemDepartmentsAsync(connection, null, actor, cancellation);
        var departments = new List<object>();
        await using (var list = new SqlCommand("SELECT Code,Name FROM security.Department ORDER BY SortOrder,Code;", connection))
        await using (var reader = await list.ExecuteReaderAsync(cancellation))
            while (await reader.ReadAsync(cancellation))
                if (!forbidden.Contains(reader.GetString(0)))
                    departments.Add(new
                    {
                        value = reader.GetString(0),
                        label = reader.GetString(1)
                    });
        return Ok(new
        {
            success = true,
            data = new
            {
                canManage,
                scopes,
                departments,
                canGrantAll = !forbidden.Contains("all")
            }
        });
    });
}
