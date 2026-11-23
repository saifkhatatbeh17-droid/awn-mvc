using awn_mvc.Authentication;
using awn_mvc.Attendance;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[ApiController, Route("api/attendance"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AttendanceController(AttendanceService service, ILogger<AttendanceController> logger) : ControllerBase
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
        catch (SqlException e) { logger.LogError(e, "Attendance operation failed"); return StatusCode(503, new { success = false, message = "تعذر تأكيد العملية. حدّث البيانات قبل إعادة المحاولة." }); }
    }
    [HttpGet("lessons/{lesson:guid}")] public Task<IActionResult> Get(Guid lesson, [FromQuery] DateOnly date, [FromQuery] Guid? schoolId, CancellationToken cancellation) => Execute(a => service.GetAsync(a, schoolId, lesson, date, cancellation));
    [HttpPut("lessons/{lesson:guid}")] public Task<IActionResult> Save(Guid lesson, [FromQuery] DateOnly date, [FromQuery] Guid? schoolId, AttendanceInput input, CancellationToken cancellation) => Execute(a => service.SaveAsync(a, schoolId, lesson, date, input, cancellation));
    [HttpPost("lessons/{lesson:guid}/decision")] public Task<IActionResult> Decide(Guid lesson, [FromQuery] DateOnly date, [FromQuery] Guid? schoolId, AttendanceDecision input, CancellationToken cancellation) => Execute(a => service.DecideAsync(a, schoolId, lesson, date, input, cancellation));
    [HttpGet("history")] public Task<IActionResult> History([FromQuery] Guid? schoolId, [FromQuery] Guid? studentId, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] string? cursor, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => service.HistoryAsync(a, schoolId, studentId, from, to, cursor, offset, limit, cancellation));
    [HttpGet("classes")] public Task<IActionResult> Classes([FromQuery] Guid? schoolId, [FromQuery] DateOnly? date, CancellationToken cancellation) => Execute(a => service.ClassesAsync(a, schoolId, date, cancellation));
    [HttpGet("classes/{id:guid}")] public Task<IActionResult> Daily(Guid id, [FromQuery] DateOnly date, [FromQuery] Guid? schoolId, CancellationToken cancellation) => Execute(a => service.GetAsync(a, schoolId, id, date, cancellation, true));
    [HttpPut("classes/{id:guid}")] public Task<IActionResult> SaveDaily(Guid id, [FromQuery] DateOnly date, [FromQuery] Guid? schoolId, AttendanceInput input, CancellationToken cancellation) => Execute(a => service.SaveAsync(a, schoolId, id, date, input, cancellation, true));
    [HttpPost("classes/{id:guid}/decision")] public Task<IActionResult> DecideDaily(Guid id, [FromQuery] DateOnly date, [FromQuery] Guid? schoolId, AttendanceDecision input, CancellationToken cancellation) => Execute(a => service.DecideAsync(a, schoolId, id, date, input, cancellation, true));
    [HttpGet("staff")] public Task<IActionResult> Staff([FromQuery] Guid? schoolId, [FromQuery] DateOnly? date, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => service.StaffAsync(a, schoolId, date, offset, limit, cancellation));
    [HttpPut("staff/{employee:guid}")] public Task<IActionResult> SaveStaff(Guid employee, [FromQuery] Guid? schoolId, [FromQuery] DateOnly date, StaffAttendanceInput input, CancellationToken cancellation) => Execute(a => service.SaveStaffAsync(a, schoolId, employee, date, input, cancellation)); [HttpGet("summary")] public Task<IActionResult> Summary([FromQuery] Guid? schoolId, [FromQuery] DateOnly? date, CancellationToken cancellation) => Execute(a => service.SummaryAsync(a, schoolId, date, cancellation));
    [HttpGet("absences")] public Task<IActionResult> Absences([FromQuery] DateOnly? date, CancellationToken cancellation) => Execute(a => service.AbsencesAsync(a, date, cancellation));
}
