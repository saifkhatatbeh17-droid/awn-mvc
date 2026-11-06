using awn_mvc.Authentication;
using awn_mvc.Learning;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[ApiController, Authorize, AutoValidateAntiforgeryToken, Route("api/learning/{school:guid}")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class LearningController(LearningService learning, ILogger<LearningController> logger) : ControllerBase
{
    private async Task<IActionResult> Run(Func<AccountSession, Task<object>> action, int status = 200)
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
        catch (SqlException e) when (e.Number == 52410) { return StatusCode(403, new { success = false, message = "الترخيص لا يسمح بهذا الإجراء." }); }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and < 53000) { logger.LogWarning(e, "Learning conflict"); return Conflict(new { success = false, message = "تعارض مع حالة الواجب أو المصدر أو تعديل متزامن. احتفظ بقيمك وحدّث البيانات قبل إعادة المحاولة." }); }
        catch (SqlException e) { logger.LogError(e, "Learning unavailable"); return StatusCode(503, new { success = false, message = "تعذر تأكيد العملية. احتفظ بإجاباتك وحدّث حالة الواجب أو المصدر قبل إعادة المحاولة." }); }
    }
    [HttpGet("assignment-options")] public Task<IActionResult> AssignmentOptions(Guid school,CancellationToken ct) => Run(a=>learning.AssignmentOptions(a,school,ct));
    [HttpGet("assignments")] public Task<IActionResult> AssignmentList(Guid school, int offset = 0, int limit = 50, CancellationToken cancellation = default, string? status = null, string? q = null) => Run(a => learning.List(a, school, false, offset, limit, cancellation,status,q));
    [HttpGet("assignments/{id:guid}")] public Task<IActionResult> AssignmentGet(Guid school, Guid id, CancellationToken cancellation) => Run(a => learning.Get(a, school, id, false, cancellation));
    [HttpPost("assignments")] public Task<IActionResult> AssignmentCreate(Guid school, AssignmentInput x, CancellationToken cancellation) => Run(a => learning.SaveAssignment(a, school, x, false, cancellation), 201);
    [HttpPut("assignments/{id:guid}")] public Task<IActionResult> AssignmentUpdate(Guid school, Guid id, AssignmentInput x, CancellationToken cancellation) => id != x.Id ? Task.FromResult<IActionResult>(BadRequest()) : Run(a => learning.SaveAssignment(a, school, x, true, cancellation));
    [HttpPost("assignments/{id:guid}/decision")] public Task<IActionResult> AssignmentDecision(Guid school, Guid id, LearningDecision x, CancellationToken cancellation) => Run(a => learning.Decide(a, school, id, false, x, cancellation));
    [HttpGet("resources")] public Task<IActionResult> ResourceList(Guid school, int offset = 0, int limit = 50, CancellationToken cancellation = default) => Run(a => learning.List(a, school, true, offset, limit, cancellation));
    [HttpGet("resources/{id:guid}")] public Task<IActionResult> ResourceGet(Guid school, Guid id, CancellationToken cancellation) => Run(a => learning.Get(a, school, id, true, cancellation));
    [HttpPost("resources")] public Task<IActionResult> ResourceCreate(Guid school, ResourceInput x, CancellationToken cancellation) => Run(a => learning.SaveResource(a, school, x, false, cancellation), 201);
    [HttpPut("resources/{id:guid}")] public Task<IActionResult> ResourceUpdate(Guid school, Guid id, ResourceInput x, CancellationToken cancellation) => id != x.Id ? Task.FromResult<IActionResult>(BadRequest()) : Run(a => learning.SaveResource(a, school, x, true, cancellation));
    [HttpPost("resources/{id:guid}/decision")] public Task<IActionResult> ResourceDecision(Guid school, Guid id, LearningDecision x, CancellationToken cancellation) => Run(a => learning.Decide(a, school, id, true, x, cancellation));
    [HttpGet("assignments/{id:guid}/submission")] public Task<IActionResult> Submission(Guid school, Guid id, Guid? submissionId, CancellationToken cancellation) => Run(a => learning.Submission(a, school, id, submissionId, cancellation));
    [HttpPut("assignments/{id:guid}/submission")] public Task<IActionResult> SaveSubmission(Guid school, Guid id, SubmissionInput x, CancellationToken cancellation) => Run(a => learning.SaveSubmission(a, school, id, x, cancellation));
    [HttpPost("assignments/{id:guid}/submissions/{submission:guid}/review")] public Task<IActionResult> Review(Guid school, Guid id, Guid submission, ReviewInput x, CancellationToken cancellation) => Run(a => learning.Review(a, school, id, submission, x, cancellation));
}
