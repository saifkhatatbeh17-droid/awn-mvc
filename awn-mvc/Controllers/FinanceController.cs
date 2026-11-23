using awn_mvc.Authentication;
using awn_mvc.Finance;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using System.Text.Json;
namespace awn_mvc.Controllers;

[ApiController, Authorize, AutoValidateAntiforgeryToken, Route("api/finance/{school:guid}")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class FinanceController(FinanceService finance, ILogger<FinanceController> logger) : Controller
{
    private async Task<IActionResult> Execute(Func<AccountSession, Task<object>> action, int status = 200)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        try
        {
            return StatusCode(status, new
            {
                success = true,
                data = await action(a)
            });
        }
        catch (OperationProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) when (e.Number is 2601 or 2627) { return Conflict(new { success = false, message = "القيمة أو الحساب موجود مسبقًا. حدّث القائمة وتحقق قبل إعادة الإدخال." }); }
        catch (SqlException e) when (e.Number == 1205 || e.Number == 547 || e.Number is >= 51000 and < 53000) { logger.LogWarning(e, "Finance conflict"); return Conflict(new { success = false, message = "تعذر تنفيذ الحركة لتعارض أو تغير البيانات. القيم المدخلة محفوظة؛ حدّث الكشف وأعد المحاولة بالمرجع نفسه." }); }
        catch (SqlException e) { logger.LogError(e, "Finance service unavailable"); return StatusCode(503, new { success = false, message = "تعذر الوصول إلى الخدمة المالية. احتفظ بمرجع العملية وتحقق من الكشف قبل إعادة المحاولة." }); }
    }
    [HttpGet("catalog")] public Task<IActionResult> Catalog(Guid school, string? search, int offset = 0, int limit = 50, CancellationToken cancellation = default) => Execute(a => finance.Catalog(a, school, search, offset, limit, cancellation));
    [HttpGet("accounts")] public Task<IActionResult> Accounts(Guid school, Guid? studentId, string? search, int offset = 0, int limit = 50, CancellationToken cancellation = default) => Execute(a => finance.ListAccounts(a, school, studentId, search, offset, limit, cancellation));
    [HttpGet("accounts/{id:guid}")] public Task<IActionResult> Statement(Guid school, Guid id, CancellationToken cancellation) => Execute(a => finance.Statement(a, school, id, cancellation));
    [HttpGet("approvals")] public Task<IActionResult> Requests(Guid school, int offset = 0, int limit = 50, CancellationToken cancellation = default) => Execute(a => finance.Requests(a, school, offset, limit, cancellation));
    [HttpGet("sibling-discounts")] public Task<IActionResult> SiblingDiscounts(Guid school, Guid? yearId, CancellationToken cancellation) => Execute(a => finance.SiblingDiscounts(a, school, yearId, cancellation));
    [HttpPut("sibling-discounts/policy")] public Task<IActionResult> SaveSiblingPolicy(Guid school, SiblingPolicyInput x, CancellationToken cancellation) => Execute(a => finance.SaveSiblingPolicy(a, school, x, cancellation));
    [HttpPost("sibling-discounts/requests")] public Task<IActionResult> RequestSiblingDiscounts(Guid school, SiblingRequestInput x, CancellationToken cancellation) => Execute(a => finance.RequestSiblingDiscounts(a, school, x, cancellation));
    [HttpGet("receipts/{id:guid}")] public Task<IActionResult> Receipt(Guid school, Guid id, CancellationToken cancellation) => Execute(a => finance.Receipt(a, school, id, cancellation));
    [HttpPost("items")] public Task<IActionResult> Item(Guid school, FeeItemInput x, CancellationToken cancellation) => Execute(async a => new { id = await finance.CreateItem(a, school, x, cancellation) }, 201);
    [HttpPost("accounts")] public Task<IActionResult> Account(Guid school, FeeAccountInput x, CancellationToken cancellation) => Execute(async a => new { id = await finance.CreateAccount(a, school, x, cancellation) }, 201);
    [HttpPost("accounts/{id:guid}/charges")] public Task<IActionResult> Charge(Guid school, Guid id, ChargeInput x, CancellationToken cancellation) => Execute(async a => new { id = await finance.CreateCharge(a, school, id, x, cancellation) }, 201);
    [HttpPost("charges/{id:guid}/schedule")] public Task<IActionResult> Schedule(Guid school, Guid id, ScheduleInput x, CancellationToken cancellation) => Execute(async a => new { id = await finance.Schedule(a, school, id, x, cancellation) });
    [HttpPost("installments/{id:guid}/payments")] public Task<IActionResult> Payment(Guid school, Guid id, PaymentInput x, CancellationToken cancellation) => Execute(async a => new { id = await finance.Pay(a, school, id, x, cancellation) }, 201);
    [HttpPost("charges/{id:guid}/approvals")] public Task<IActionResult> RequestApproval(Guid school, Guid id, ApprovalInput x, CancellationToken cancellation) => Execute(async a => new { id = await finance.Request(a, school, id, x, cancellation) }, 201);
    [HttpPost("approvals/{id:guid}/decision")] public Task<IActionResult> Decision(Guid school, Guid id, DecisionInput x, CancellationToken cancellation) => Execute(async a => new { id = await finance.Decide(a, school, id, x, cancellation) });
    [HttpGet("/finance/receipts/{school:guid}/{id:guid}")]
    public async Task<IActionResult> PrintReceipt(Guid school, Guid id, CancellationToken cancellation)
    {
        var result = await Execute(a => finance.Receipt(a, school, id, cancellation));
        if (result is ObjectResult { StatusCode: 200, Value: not null } value)
        {
            var model = JsonSerializer.SerializeToElement(value.Value).GetProperty("data");
            var a = (AccountSession)HttpContext.Items[typeof(AccountSession)]!;
            ViewData["ReturnUrl"] = a.Role == "parent" ? "/parent-dashboard.html#view-fees" : a.Role == "principal" ? "/principal-dashboard.html" : $"/admin-operations.html?schoolId={school}";
            return View("Receipt", model);
        }
        return result;
    }
}
