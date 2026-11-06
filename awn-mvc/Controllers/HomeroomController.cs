using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[ApiController, Route("api/homeroom"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class HomeroomController(HomeroomService service, ILogger<HomeroomController> logger) : ControllerBase
{
    private async Task<IActionResult> Execute(Func<AccountSession, Task<object>> action)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        try
        {
            return Ok(new
            {
                success = true,
                data = await action(a)
            });
        }
        catch (OperationProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) when (e.Number == 52410) { return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." }); }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and <= 52999) { return Conflict(new { success = false, message = "تعارض مع تعديل متزامن أو سجل مرتبط. لم تُحفظ العملية؛ حدّث البيانات." }); }
        catch (SqlException e) { logger.LogError(e, "Homeroom operation failed"); return StatusCode(503, new { success = false, message = "تعذر تأكيد العملية. حدّث البيانات قبل إعادة المحاولة." }); }
    }
    [HttpGet] public Task<IActionResult> Options(CancellationToken ct) => Execute(a=>service.Options(a,ct));
    [HttpPost] public Task<IActionResult> Assign(HomeroomInput input,CancellationToken ct) => Execute(a=>service.Assign(a,input,ct));
    [HttpPost("{id:guid}/end")] public Task<IActionResult> End(Guid id,HomeroomEnd input,CancellationToken ct) => Execute(a=>service.End(a,id,input,ct));
    [HttpGet("{id:guid}/grades")] public Task<IActionResult> Grades(Guid id,[FromQuery] Guid? termId,[FromQuery] Guid? studentId,CancellationToken ct) => Execute(a=>service.Grades(a,id,termId,studentId,ct));
    [HttpPost("{id:guid}/grades/return")] public Task<IActionResult> ReturnGrades(Guid id,HomeroomGradeReturn input,CancellationToken ct) => Execute(a=>service.ReturnGrades(a,id,input,ct));
    [HttpPost("{id:guid}/grades/approve")] public Task<IActionResult> ApproveGrades(Guid id,HomeroomGradeDecision input,CancellationToken ct) => Execute(a=>service.ApproveGrades(a,id,input,ct));
    [HttpGet("{id:guid}/registry")] public Task<IActionResult> Registry(Guid id,[FromQuery] Guid? studentId,[FromQuery] DateOnly? from,[FromQuery] DateOnly? to,[FromQuery] int offset=0,[FromQuery] int limit=50,CancellationToken ct=default) => Execute(a=>service.Registry(a,id,studentId,from,to,offset,limit,ct));
}
