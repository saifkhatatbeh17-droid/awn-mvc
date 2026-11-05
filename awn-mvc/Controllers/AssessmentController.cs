using awn_mvc.Authentication;
using awn_mvc.Assessment;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[ApiController, Authorize, AutoValidateAntiforgeryToken, Route("api/assessment/{school:guid}")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AssessmentController(QuestionBankService bank, ExamService exams, ILogger<AssessmentController> logger) : ControllerBase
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
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and < 53000) { logger.LogWarning(e, "Assessment conflict"); return Conflict(new { success = false, message = "تعارض مع حالة الاختبار أو تعديل متزامن. احتفظ بقيمك وحدّث البيانات قبل إعادة المحاولة." }); }
        catch (SqlException e) { logger.LogError(e, "Assessment unavailable"); return StatusCode(503, new { success = false, message = "تعذر تأكيد العملية. احتفظ بإجاباتك وحدّث حالة الاختبار قبل إعادة المحاولة." }); }
    }
    [HttpGet("questions")] public Task<IActionResult> Questions(Guid school, string? search, Guid? subjectId, int offset = 0, int limit = 50, CancellationToken cancellation = default) => Run(a => bank.List(a, school, search, subjectId, offset, limit, cancellation));
    [HttpGet("questions/{id:guid}")] public Task<IActionResult> Question(Guid school, Guid id, CancellationToken cancellation) => Run(a => bank.Get(a, school, id, cancellation));
    [HttpGet("subjects")] public Task<IActionResult> Subjects(Guid school, CancellationToken cancellation) => Run(a => bank.Subjects(a, school, cancellation));
    [HttpPost("questions")] public Task<IActionResult> CreateQuestion(Guid school, QuestionInput x, CancellationToken cancellation) => Run(a => bank.CreateVersion(a, school, x, cancellation), 201);
    [HttpGet("assignments")] public Task<IActionResult> Assignments(Guid school, CancellationToken cancellation) => Run(a => exams.Assignments(a, school, cancellation));
    [HttpGet("exams")] public Task<IActionResult> Exams(Guid school, int offset = 0, int limit = 50, CancellationToken cancellation = default) => Run(a => exams.List(a, school, offset, limit, cancellation));
    [HttpGet("exams/{id:guid}")] public Task<IActionResult> Exam(Guid school, Guid id, CancellationToken cancellation) => Run(a => exams.Get(a, school, id, cancellation));
    [HttpPost("exams")] public Task<IActionResult> CreateExam(Guid school, ExamInput x, CancellationToken cancellation) => Run(a => exams.Save(a, school, null, x, cancellation), 201);
    [HttpPut("exams/{id:guid}")] public Task<IActionResult> UpdateExam(Guid school, Guid id, ExamInput x, CancellationToken cancellation) => Run(a => exams.Save(a, school, id, x, cancellation));
    [HttpPost("exams/{id:guid}/decision")] public Task<IActionResult> Decision(Guid school, Guid id, ExamDecision x, CancellationToken cancellation) => Run(a => exams.Decide(a, school, id, x, cancellation));
    [HttpPost("exams/{id:guid}/attempts")] public Task<IActionResult> Start(Guid school, Guid id, AttemptInput x, CancellationToken cancellation) => Run(a => exams.Start(a, school, id, x, cancellation), 201);
    [HttpGet("attempts/{id:guid}")] public Task<IActionResult> Attempt(Guid school, Guid id, CancellationToken cancellation) => Run(a => exams.Attempt(a, school, id, cancellation));
    [HttpPut("attempts/{id:guid}/answers")] public Task<IActionResult> Answers(Guid school, Guid id, AnswerSet x, CancellationToken cancellation) => Run(a => exams.SaveAnswers(a, school, id, x, cancellation));
    [HttpPost("attempts/{id:guid}/grade")] public Task<IActionResult> Grade(Guid school, Guid id, GradingInput x, CancellationToken cancellation) => Run(a => exams.Grade(a, school, id, x, cancellation));
}
