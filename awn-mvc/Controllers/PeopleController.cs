using awn_mvc.Authentication;
using awn_mvc.PeopleManagement;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/people"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class PeopleController(PeopleService people, ILogger<PeopleController> logger) : ControllerBase
{
    private async Task<IActionResult> Execute(Func<AccountSession, Task<object>> action, int status = 200)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession actor)
            return Unauthorized();
        try
        {
            return StatusCode(status, new
            {
                success = true,
                data = await action(actor)
            });
        }
        catch (PeopleProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) when (e.Number == 52410) { return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." }); }
        catch (SqlException e) when (e.Number is 2601 or 2627) { return Conflict(new { success = false, message = "رقم الملف أو الشخص مرتبط بسجل آخر. حدّث القائمة." }); }
        catch (SqlException e) when (e.Number == 1205) { return Conflict(new { success = false, message = "حدث تعديل متزامن. حدّث القائمة وأعد المحاولة." }); }
        catch (SqlException e) when (e.Number == 547 || e.Number is >= 51000 and <= 52999) { return Conflict(new { success = false, message = "يتعارض التعديل مع بيانات مرتبطة أو قواعد المدرسة." }); }
        catch (SqlException e) { logger.LogError(e, "People database operation failed"); return StatusCode(503, new { success = false, message = "تعذر تأكيد العملية. حدّث القائمة قبل المحاولة مجددًا." }); }
    }
    [HttpGet("{schoolId:guid}/{kind}")]
    public Task<IActionResult> List(Guid schoolId, string kind, [FromQuery] int offset = 0, [FromQuery] int limit = 100, [FromQuery] string? search = null, [FromQuery] bool includeArchived = false, CancellationToken cancellation = default)
        => Execute(actor => people.ListAsync(actor, schoolId, kind, offset, limit, search, includeArchived, cancellation));
    [HttpGet("{schoolId:guid}/{kind}/accounts")]
    public Task<IActionResult> Accounts(Guid schoolId, string kind, [FromQuery] int offset = 0, [FromQuery] int limit = 100, [FromQuery] string? search = null, CancellationToken cancellation = default)
        => Execute(actor => people.CandidatesAsync(actor, schoolId, kind, offset, limit, search, cancellation));
    [HttpPost("{schoolId:guid}/{kind}")]
    public Task<IActionResult> Create(Guid schoolId, string kind, PersonInput input, CancellationToken cancellation)
        => Execute(async actor => new { id = await people.SaveAsync(actor, schoolId, kind, null, input, cancellation) }, 201);
    [HttpPatch("{schoolId:guid}/{kind}/{id:guid}")]
    public Task<IActionResult> Update(Guid schoolId, string kind, Guid id, PersonInput input, CancellationToken cancellation)
        => Execute(async actor => new { id = await people.SaveAsync(actor, schoolId, kind, id, input, cancellation) });
}
