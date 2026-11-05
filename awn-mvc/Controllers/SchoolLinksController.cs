using awn_mvc.Authentication;
using awn_mvc.SchoolLinks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[ApiController, Route("api/school-links"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class SchoolLinksController(SchoolLinksService service, ILogger<SchoolLinksController> logger) : ControllerBase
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
        catch (LinkProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) when (e.Number == 52410) { return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." }); }
        catch (SqlException e) when (e.Number is 2601 or 2627 or 1205) { return Conflict(new { success = false, message = "يوجد تكرار أو تعديل متزامن. حدّث القائمة وأعد المحاولة." }); }
        catch (SqlException e) when (e.Number == 547 || e.Number is >= 51000 and <= 52999) { return Conflict(new { success = false, message = "يتعارض الإجراء مع العلاقات أو قواعد المدرسة." }); }
        catch (SqlException e) { logger.LogError(e, "School links SQL operation failed"); return StatusCode(503, new { success = false, message = "تعذر تأكيد العملية. حدّث القائمة قبل إعادة المحاولة." }); }
    }
    [HttpGet("{school:guid}/{kind}"), Authorize]
    public Task<IActionResult> List(Guid school, string kind, [FromQuery] string? search = null, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => service.ListAsync(a, school, kind, search, offset, limit, cancellation));
    [HttpGet("{school:guid}/options/{kind}"), Authorize]
    public Task<IActionResult> Options(Guid school, string kind, [FromQuery] Guid? yearId = null, [FromQuery] Guid? classId = null, [FromQuery] string? search = null, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => service.OptionsAsync(a, school, kind, yearId, classId, search, offset, limit, cancellation));
    [HttpPost("{school:guid}/guardians"), Authorize]
    public Task<IActionResult> CreateGuardian(Guid school, GuardianLinkInput input, CancellationToken cancellation) => Execute(async a => new { id = await service.SaveGuardianAsync(a, school, null, input, cancellation) }, 201);
    [HttpPatch("{school:guid}/guardians/{id:guid}"), Authorize]
    public Task<IActionResult> UpdateGuardian(Guid school, Guid id, GuardianLinkInput input, CancellationToken cancellation) => Execute(async a => new { id = await service.SaveGuardianAsync(a, school, id, input, cancellation) });
    [HttpPost("{school:guid}/teaching"), Authorize]
    public Task<IActionResult> CreateTeaching(Guid school, TeachingInput input, CancellationToken cancellation) => Execute(async a => new { id = await service.SaveTeachingAsync(a, school, null, input, cancellation) }, 201);
    [HttpPatch("{school:guid}/teaching/{id:guid}"), Authorize]
    public Task<IActionResult> UpdateTeaching(Guid school, Guid id, TeachingInput input, CancellationToken cancellation) => Execute(async a => new { id = await service.SaveTeachingAsync(a, school, id, input, cancellation) });
    [HttpGet("/api/family/children"), Authorize(Roles = "parent")]
    public Task<IActionResult> Children([FromQuery] string? area = null, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => service.MineAsync(a, area, null, offset, limit, cancellation));
    [HttpGet("/api/family/children/{student:guid}/{area}"), Authorize(Roles = "parent")]
    public Task<IActionResult> Child(Guid student, string area, CancellationToken cancellation) => Execute(a => service.MineAsync(a, area, student, 0, 1, cancellation));
    [HttpGet("/api/teaching/mine"), Authorize(Roles = "teacher")]
    public Task<IActionResult> Teaching([FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => service.MineAsync(a, null, null, offset, limit, cancellation));
}
