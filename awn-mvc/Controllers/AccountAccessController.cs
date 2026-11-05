using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[ApiController, Route("api/admin/access"), Authorize(Roles = "admin,platform_owner"), AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AccountAccessController(AccountAccessService service, ILogger<AccountAccessController> logger) : ControllerBase
{
    private async Task<IActionResult> Execute(Func<AccountSession, Task<object>> action, int status = 200)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        if (!AdminAccountManagement.CanManage(a))
            return StatusCode(403, new
            {
                success = false,
                message = "إدارة إسنادات الحسابات متاحة لمدير المنظومة."
            });
        try
        {
            return StatusCode(status, new
            {
                success = true,
                data = await action(a)
            });
        }
        catch (OperationProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) when (e.Number is 2601 or 2627 or 1205) { return Conflict(new { success = false, message = "اسم مستخدم أو إسناد مكرر أو تعديل متزامن؛ حدّث البيانات." }); }
        catch (SqlException e) { logger.LogError(e, "Account access operation failed"); return StatusCode(e.Number == 52410 ? 403 : 503, new { success = false, message = "تعذر تأكيد إجراء الحساب؛ حدّث البيانات قبل المحاولة." }); }
    }

    [HttpGet("users")] public Task<IActionResult> Users([FromQuery] Guid schoolId, [FromQuery] string? search, [FromQuery] int offset = 0, [FromQuery] int limit = 20, CancellationToken cancellation = default) => Execute(a => service.UsersAsync(a, schoolId, search, offset, limit, cancellation));
    [HttpGet("{user:guid}")] public Task<IActionResult> Grants(Guid user, [FromQuery] Guid schoolId, CancellationToken cancellation) => Execute(a => service.GrantsAsync(a, user, schoolId, cancellation));
    [HttpPost] public Task<IActionResult> Grant([FromQuery] Guid schoolId, AccessGrantInput input, CancellationToken cancellation) => Execute(a => service.GrantAsync(a, schoolId, input, cancellation), 201);
    [HttpPost("{grant:guid}/revoke")] public Task<IActionResult> Revoke(Guid grant, [FromQuery] Guid schoolId, AccessRevokeInput input, CancellationToken cancellation) => Execute(a => service.RevokeAsync(a, grant, schoolId, input, cancellation));
    [HttpPut("{user:guid}/basics")] public Task<IActionResult> Basics(Guid user, [FromQuery] Guid schoolId, AccountBasicsInput input, CancellationToken cancellation) => Execute(a => service.BasicsAsync(a, user, schoolId, input, cancellation));
}
