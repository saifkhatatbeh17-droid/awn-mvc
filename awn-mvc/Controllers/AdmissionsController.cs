using awn_mvc.Admissions;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/admissions/{school:guid}"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AdmissionsController(AdmissionsService service, ILogger<AdmissionsController> logger) : ControllerBase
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
        catch (SqlException e) when (e.Number == 53200)
        {
            return Conflict(new { success = false, message = "لا يمكن اتخاذ قرار على طلب مسجل نهائياً أو مسحوب." });
        }
        catch (SqlException e) when (e.Number == 53201)
        {
            return Conflict(new { success = false, message = "الموظف المضيف غير موجود أو غير نشط في المدرسة." });
        }
        catch (SqlException e) when (e.Number == 53202)
        {
            return Conflict(new { success = false, message = "وقت المغادرة لا يمكن أن يسبق وقت الوصول." });
        }
        catch (SqlException e) when (e.Number == 53203)
        {
            return Conflict(new { success = false, message = "يجب توثيق سبب القرار عند الرفض أو الإدراج في قائمة الانتظار." });
        }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and <= 52999)
        {
            logger.LogWarning(e, "Admissions conflict");
            return Conflict(new { success = false, message = "تعارض مع تعديل متزامن أو قيد قائم. حدّث البيانات وأعد المحاولة." });
        }
        catch (SqlException e)
        {
            logger.LogError(e, "Admissions operation failed");
            return StatusCode(503, new { success = false, message = "تعذر إكمال العملية في خدمة القبول والاستقبال. حاول لاحقاً." });
        }
    }

    // 1. Lookups
    [HttpGet("options")]
    public Task<IActionResult> Options(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetOptions(a, school, cancellation));

    // 2. Applications
    [HttpGet("applications")]
    public Task<IActionResult> Applications(
        Guid school,
        [FromQuery] string? status,
        [FromQuery] Guid? schoolYearId,
        [FromQuery] Guid? gradeLevelId,
        [FromQuery] string? cursor,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetApplications(a, school, status, schoolYearId, gradeLevelId, cursor, offset, limit, cancellation));

    [HttpGet("applications/{id:guid}")]
    public Task<IActionResult> Application(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.GetApplication(a, school, id, cancellation));

    [HttpPost("applications")]
    public Task<IActionResult> CreateApplication(Guid school, CreateApplicationInput input, CancellationToken cancellation) =>
        Execute(a => service.CreateApplication(a, school, input, cancellation), 201);

    [HttpPost("applications/{id:guid}/decision")]
    public Task<IActionResult> DecideApplication(Guid school, Guid id, ApplicationDecisionInput input, CancellationToken cancellation) =>
        Execute(a => service.DecideApplication(a, school, id, input, cancellation));

    [HttpPost("applications/{id:guid}/enroll")]
    public Task<IActionResult> EnrollApplication(Guid school, Guid id, EnrollApplicationInput input, CancellationToken cancellation) =>
        Execute(a => service.EnrollApplication(a, school, id, input, cancellation));

    // 3. Visitor Log
    [HttpGet("visitors")]
    public Task<IActionResult> Visitors(
        Guid school,
        [FromQuery] DateOnly? date,
        [FromQuery] Guid? hostEmployeeId,
        [FromQuery] string? cursor,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetVisitors(a, school, date, hostEmployeeId, cursor, offset, limit, cancellation));

    [HttpPost("visitors")]
    public Task<IActionResult> LogArrival(Guid school, VisitorArrivalInput input, CancellationToken cancellation) =>
        Execute(a => service.LogVisitorArrival(a, school, input, cancellation), 201);

    [HttpPost("visitors/{id:guid}/departure")]
    public Task<IActionResult> LogDeparture(Guid school, Guid id, VisitorDepartureInput input, CancellationToken cancellation) =>
        Execute(a => service.LogVisitorDeparture(a, school, id, input, cancellation));
}
