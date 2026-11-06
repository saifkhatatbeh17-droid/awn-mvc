using awn_mvc.Authentication;
using awn_mvc.Grading;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[ApiController, Authorize, AutoValidateAntiforgeryToken, Route("api/grading/{school:guid}")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class GradingController(GradingService grading, ILogger<GradingController> logger) : Controller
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
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and < 53000) { logger.LogWarning(e, "Grading conflict"); return Conflict(new { success = false, message = "تعارض مع حالة سجل العلامات أو تعديل متزامن. احتفظ بقيمك وحدّث البيانات قبل إعادة المحاولة." }); }
        catch (SqlException e) { logger.LogError(e, "Grading unavailable"); return StatusCode(503, new { success = false, message = "تعذر تأكيد العملية. احتفظ بإجاباتك وحدّث حالة سجل العلامات قبل إعادة المحاولة." }); }
    }

    [HttpGet("sheets/options")] public Task<IActionResult> SheetOptions(Guid school,CancellationToken cancellation) => Run(a=>grading.SheetOptions(a,school,cancellation));
    [HttpPost("sheets")] public Task<IActionResult> EnsureSheet(Guid school,BookInput x,CancellationToken cancellation) => Run(a=>grading.CreateBook(a,school,x,cancellation,true));
    [HttpPost("books/{id:guid}/sync-exams")] public Task<IActionResult> SyncSheet(Guid school,Guid id,CancellationToken cancellation) => Run(a=>grading.SyncSheet(a,school,id,cancellation));
    [HttpGet("options")] public Task<IActionResult> Options(Guid school, CancellationToken cancellation) => Run(a => grading.Options(a, school, cancellation));
    [HttpGet("policies")] public Task<IActionResult> Policies(Guid school, int offset = 0, int limit = 50, CancellationToken cancellation = default) => Run(a => grading.Policies(a, school, offset, limit, cancellation));
    [HttpGet("policies/{id:guid}")] public Task<IActionResult> Policy(Guid school, Guid id, CancellationToken cancellation) => Run(a => grading.GetPolicy(a, school, id, cancellation));
    [HttpPost("policies")] public Task<IActionResult> CreatePolicy(Guid school, PolicyInput x, CancellationToken cancellation) => Run(a => grading.SavePolicy(a, school, x, false, cancellation), 201);
    [HttpPut("policies/{id:guid}")] public Task<IActionResult> UpdatePolicy(Guid school, Guid id, PolicyInput x, CancellationToken cancellation) => id != x.Id ? Task.FromResult<IActionResult>(BadRequest()) : Run(a => grading.SavePolicy(a, school, x, true, cancellation));
    [HttpPost("policies/{id:guid}/decision")] public Task<IActionResult> PolicyDecision(Guid school, Guid id, PolicyDecision x, CancellationToken cancellation) => Run(a => grading.DecidePolicy(a, school, id, x, cancellation));
    [HttpGet("books")] public Task<IActionResult> Books(Guid school, int offset = 0, int limit = 50, CancellationToken cancellation = default) => Run(a => grading.Books(a, school, offset, limit, cancellation));
    [HttpGet("books/{id:guid}")] public Task<IActionResult> Book(Guid school, Guid id, CancellationToken cancellation) => Run(a => grading.GetBook(a, school, id, cancellation));
    [HttpPost("books")] public Task<IActionResult> CreateBook(Guid school, BookInput x, CancellationToken cancellation) => Run(a => grading.CreateBook(a, school, x, cancellation), 201);
    [HttpPut("books/{id:guid}/sheet-marks")] public Task<IActionResult> SaveSheet(Guid school,Guid id,GradeSet x,CancellationToken cancellation) => Run(a=>grading.SaveGrades(a,school,id,x,cancellation,true));
    [HttpPut("books/{id:guid}/marks")] public Task<IActionResult> SaveGrades(Guid school, Guid id, GradeSet x, CancellationToken cancellation) => Run(a => grading.SaveGrades(a, school, id, x, cancellation));
    [HttpPost("books/{id:guid}/decision")] public Task<IActionResult> BookDecision(Guid school, Guid id, BookDecision x, CancellationToken cancellation) => Run(a => grading.DecideBook(a, school, id, x, cancellation));
    [HttpGet("books/{id:guid}/sources")] public Task<IActionResult> Sources(Guid school, Guid id, CancellationToken cancellation) => Run(a => grading.Sources(a, school, id, cancellation));
    [HttpPost("books/{id:guid}/import-preview")] public Task<IActionResult> Preview(Guid school, Guid id, GradeImport x, CancellationToken cancellation) => Run(a => grading.Import(a, school, id, x, false, cancellation));
    [HttpPost("books/{id:guid}/import")] public Task<IActionResult> Import(Guid school, Guid id, GradeImport x, CancellationToken cancellation) => Run(a => grading.Import(a, school, id, x, true, cancellation));
    [HttpGet("results")] public Task<IActionResult> Results(Guid school, Guid? studentId, int offset = 0, int limit = 50, CancellationToken cancellation = default) => Run(a => grading.Results(a, school, studentId, offset, limit, cancellation));
    [HttpGet("results/{publication:guid}/{enrollment:guid}")] public Task<IActionResult> Result(Guid school, Guid publication, Guid enrollment, CancellationToken cancellation) => Run(a => grading.GetResult(a, school, publication, enrollment, cancellation));
    [HttpPost("results/{publication:guid}/{enrollment:guid}/certificates")] public Task<IActionResult> Issue(Guid school, Guid publication, Guid enrollment, CancellationToken cancellation) => Run(a => grading.Issue(a, school, publication, enrollment, cancellation), 201);
    [HttpGet("certificates/{id:guid}")] public Task<IActionResult> Certificate(Guid school, Guid id, CancellationToken cancellation) => Run(a => grading.Certificate(a, school, id, cancellation));
    [HttpGet("/certificates/{school:guid}/{id:guid}")]
    public async Task<IActionResult> Print(Guid school, Guid id, CancellationToken cancellation)
    {
        var response = await Run(a => grading.Certificate(a, school, id, cancellation));
        if (response is ObjectResult { StatusCode: 200, Value: not null } value)
        {
            Response.Headers["Referrer-Policy"] = "no-referrer";
            return View("~/Views/Grading/Certificate.cshtml", System.Text.Json.JsonSerializer.SerializeToElement(value.Value).GetProperty("data"));
        }
        return response;
    }
}
