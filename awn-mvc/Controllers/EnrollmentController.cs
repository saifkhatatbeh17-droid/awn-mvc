using awn_mvc.Authentication;
using awn_mvc.Enrollments;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[ApiController, Route("api/enrollments"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class EnrollmentController(EnrollmentService enrollments, ILogger<EnrollmentController> logger) : ControllerBase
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
        catch (EnrollmentProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) when (e.Number == 52410) { return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." }); }
        catch (SqlException e) when (e.Number is 2601 or 2627) { return Conflict(new { success = false, message = "يوجد تسجيل نشط للطالب في السنة نفسها. حدّث القائمة." }); }
        catch (SqlException e) when (e.Number == 1205) { return Conflict(new { success = false, message = "حدث تعارض متزامن. حدّث القائمة وأعد المحاولة." }); }
        catch (SqlException e) when (e.Number == 547 || e.Number is >= 51000 and <= 52999) { return Conflict(new { success = false, message = "يتعارض الإجراء مع بيانات مرتبطة أو تواريخها. لم تُحفظ العملية." }); }
        catch (SqlException e) { logger.LogError(e, "Enrollment database operation failed"); return StatusCode(503, new { success = false, message = "تعذر تأكيد العملية. حدّث القائمة قبل المحاولة مجددًا." }); }
    }
    [HttpGet("{school:guid}")]
    public Task<IActionResult> List(Guid school, [FromQuery] Guid? yearId = null, [FromQuery] string? status = null, [FromQuery] string? search = null, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default)
        => Execute(a => enrollments.ListAsync(a, school, yearId, status, search, offset, limit, cancellation));
    [HttpGet("{school:guid}/options/{kind}")]
    public Task<IActionResult> Options(Guid school, string kind, [FromQuery] Guid? yearId = null, [FromQuery] string? search = null, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default)
        => Execute(a => enrollments.OptionsAsync(a, school, kind, yearId, search, offset, limit, cancellation));
    [HttpPost("{school:guid}")]
    public Task<IActionResult> Create(Guid school, EnrollmentInput input, CancellationToken cancellation) => Execute(async a => new { id = await enrollments.SaveAsync(a, school, null, input, cancellation) }, 201);
    [HttpPatch("{school:guid}/{id:guid}")]
    public Task<IActionResult> Update(Guid school, Guid id, EnrollmentInput input, CancellationToken cancellation) => Execute(async a => new { id = await enrollments.SaveAsync(a, school, id, input, cancellation) });
    [HttpPost("{school:guid}/{id:guid}/transfer")]
    public Task<IActionResult> Transfer(Guid school, Guid id, EnrollmentTransfer input, CancellationToken cancellation) => Execute(async a => new { id = await enrollments.TransferAsync(a, school, id, input, cancellation) }, 201);
}
