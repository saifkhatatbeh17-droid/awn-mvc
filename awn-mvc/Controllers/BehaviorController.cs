using awn_mvc.Authentication;
using awn_mvc.Behavior;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/behavior/{school:guid}"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class BehaviorController(BehaviorService service, ILogger<BehaviorController> logger) : ControllerBase
{
    private async Task<IActionResult> Execute(Func<AccountSession, Task<object>> action, int successStatus = 200)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        try
        {
            var data = await action(a);
            return StatusCode(successStatus, new
            {
                success = true,
                data
            });
        }
        catch (OperationProblem e)
        {
            return StatusCode(e.Status, new { success = false, message = e.Message });
        }
        catch (SqlException e) when (e.Number == 52410)
        {
            return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." });
        }
        catch (SqlException e) when (e.Number == 52103)
        {
            return Conflict(new { success = false, message = "بيانات القيد العكسي غير مطابقة للقيد الأصلي." });
        }
        catch (SqlException e) when (e.Number is >= 52900 and <= 52999)
        {
            return Conflict(new { success = false, message = e.Message });
        }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and <= 52999)
        {
            logger.LogWarning(e, "Behavior / Incident conflict");
            return Conflict(new { success = false, message = "تعارض مع تعديل متزامن أو سجل مرتبط. لم تُحفظ العملية؛ حدّث البيانات." });
        }
        catch (SqlException e)
        {
            logger.LogError(e, "Behavior operation failed");
            return StatusCode(503, new { success = false, message = "تعذر إكمال العملية في خدمة السلوك. حاول لاحقاً." });
        }
    }

    [HttpGet("options")]
    public Task<IActionResult> Options(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetOptions(a, school, cancellation));

    [HttpGet("categories")]
    public Task<IActionResult> Categories(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetCategories(a, school, cancellation));

    [HttpPost("categories")]
    public Task<IActionResult> SaveCategory(Guid school, CategoryInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveCategory(a, school, input, cancellation), 201);

    [HttpGet("entries")]
    public Task<IActionResult> Entries(
        Guid school,
        [FromQuery] Guid? studentId,
        [FromQuery] Guid? classId,
        [FromQuery] string? cursor,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetEntries(a, school, studentId, classId, cursor, offset, limit, cancellation));

    [HttpPost("entries")]
    public Task<IActionResult> RecordEntry(Guid school, BehaviorEntryInput input, CancellationToken cancellation) =>
        Execute(a => service.RecordEntry(a, school, input, cancellation), 201);

    [HttpPost("entries/{id:guid}/reverse")]
    public Task<IActionResult> ReverseEntry(Guid school, Guid id, ReverseInput input, CancellationToken cancellation) =>
        Execute(a => service.ReverseEntry(a, school, id, input, cancellation));

    [HttpGet("incidents")]
    public Task<IActionResult> Incidents(
        Guid school,
        [FromQuery] string? status,
        [FromQuery] string? severity,
        [FromQuery] string? cursor,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetIncidents(a, school, status, severity, cursor, offset, limit, cancellation));

    [HttpGet("incidents/{id:guid}")]
    public Task<IActionResult> Incident(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.GetIncident(a, school, id, cancellation));

    [HttpPost("incidents")]
    public Task<IActionResult> ReportIncident(Guid school, IncidentInput input, CancellationToken cancellation) =>
        Execute(a => service.ReportIncident(a, school, input, cancellation), 201);

    [HttpPut("incidents/{id:guid}")]
    public Task<IActionResult> UpdateIncident(Guid school, Guid id, IncidentUpdateInput input, CancellationToken cancellation) =>
        Execute(a => service.UpdateIncident(a, school, id, input, cancellation));
}
