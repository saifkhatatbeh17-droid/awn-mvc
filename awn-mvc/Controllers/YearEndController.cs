using awn_mvc.AcademicSetup;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/year-end/{school:guid}"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class YearEndController(YearEndService service, ILogger<YearEndController> logger) : ControllerBase
{
    private async Task<IActionResult> Execute(Func<AccountSession, Task<object>> action, int successStatus = 200)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        try
        {
            return StatusCode(successStatus, new { success = true, data = await action(a) });
        }
        catch (OperationProblem e)
        {
            return StatusCode(e.Status, new { success = false, message = e.Message });
        }
        catch (SqlException e) when (e.Number == 52410)
        {
            return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." });
        }
        catch (SqlException e) when (e.Number is 2601 or 2627)
        {
            return Conflict(new { success = false, message = "توجد عملية نهاية سنة قائمة لهذه السنة." });
        }
        catch (SqlException e)
        {
            logger.LogError(e, "Year-end operation failed");
            return StatusCode(503, new { success = false, message = "تعذر تنفيذ العملية على قاعدة البيانات." });
        }
    }

    [HttpGet("settings")] public Task<IActionResult> Settings(Guid school, CancellationToken ct) => Execute(a => service.GetSettings(a, school, ct));
    [HttpPut("settings")] public Task<IActionResult> SaveSettings(Guid school, PromotionPolicyInput x, CancellationToken ct) => Execute(a => service.SaveSettings(a, school, x, ct));
    [HttpGet("run")] public Task<IActionResult> Run(Guid school, [FromQuery] Guid? fromYearId, CancellationToken ct) => Execute(a => service.GetRun(a, school, fromYearId, ct));
    [HttpPost("runs")] public Task<IActionResult> Create(Guid school, YearEndRunInput x, CancellationToken ct) => Execute(a => service.CreateRun(a, school, x, ct), 201);
    [HttpPut("runs/{run:guid}/students/{student:guid}")] public Task<IActionResult> Decide(Guid school, Guid run, Guid student, YearEndDecisionInput x, CancellationToken ct) => Execute(a => service.SaveDecision(a, school, run, student, x, ct));
    [HttpPut("runs/{run:guid}/classes")] public Task<IActionResult> ClassTarget(Guid school, Guid run, YearEndClassInput x, CancellationToken ct) => Execute(a => service.SaveClassTarget(a, school, run, x, ct));
    [HttpPost("runs/{run:guid}/submit")] public Task<IActionResult> Submit(Guid school, Guid run, CancellationToken ct) => Execute(a => service.Submit(a, school, run, ct));
    [HttpPost("runs/{run:guid}/review")] public Task<IActionResult> Review(Guid school, Guid run, YearEndReviewInput x, CancellationToken ct) => Execute(a => service.Review(a, school, run, x, ct));
    [HttpPost("runs/{run:guid}/execute")] public Task<IActionResult> Run(Guid school, Guid run, CancellationToken ct) => Execute(a => service.Execute(a, school, run, ct));
    [HttpPost("runs/{run:guid}/cancel")] public Task<IActionResult> Cancel(Guid school, Guid run, CancellationToken ct) => Execute(a => service.Cancel(a, school, run, ct));
}
