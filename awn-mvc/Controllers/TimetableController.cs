using awn_mvc.Authentication;
using awn_mvc.Timetables;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[ApiController, Route("api/timetable"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class TimetableController(TimetableService service, ILogger<TimetableController> logger) : ControllerBase
{
    private async Task<IActionResult> Execute(Func<AccountSession, Task<object>> action, int status = 200)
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
        catch (TimetableProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message, conflicts = e.Conflicts }); }
        catch (SqlException e) when (e.Number == 52410) { return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." }); }
        catch (SqlException e) when (e.Number is 2601 or 2627 or 1205) { return Conflict(new { success = false, message = "تكرار أو تعديل متزامن. حدّث البيانات وأعد المحاولة." }); }
        catch (SqlException e) when (e.Number == 547 || e.Number is >= 51000 and <= 52999) { return Conflict(new { success = false, message = "يتعارض الإجراء مع حصص أو سجلات مرتبطة. لم تُحفظ العملية." }); }
        catch (SqlException e) { logger.LogError(e, "Timetable SQL operation failed"); return StatusCode(503, new { success = false, message = "تعذر تأكيد العملية. حدّث القائمة قبل المحاولة مجددًا." }); }
    }
    [HttpGet("{school:guid}/{kind}"), Authorize(Roles = "school_admin")]
    public Task<IActionResult> List(Guid school, string kind, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => service.ListAsync(a, school, kind, offset, limit, cancellation));
    [HttpGet("{school:guid}/options/{kind}"), Authorize(Roles = "school_admin")]
    public Task<IActionResult> Options(Guid school, string kind, [FromQuery] string? search = null, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => service.OptionsAsync(a, school, kind, search, offset, limit, cancellation));
    [HttpPost("{school:guid}/{kind}"), Authorize(Roles = "school_admin")]
    public Task<IActionResult> Create(Guid school, string kind, ScheduleInput input, CancellationToken cancellation) => Execute(async a => new { id = await service.SaveAsync(a, school, kind, null, input, cancellation) }, 201);
    [HttpPatch("{school:guid}/{kind}/{id:guid}"), Authorize(Roles = "school_admin")]
    public Task<IActionResult> Update(Guid school, string kind, Guid id, ScheduleInput input, CancellationToken cancellation) => Execute(async a => new { id = await service.SaveAsync(a, school, kind, id, input, cancellation) });
    [HttpPost("{school:guid}/auto-distribute"), Authorize(Roles = "principal,school_admin")]
    public Task<IActionResult> AutoDistribute(Guid school, AutoDistributionInput input, CancellationToken cancellation) => Execute(a => service.DistributeAsync(a, school, input, cancellation));
    [HttpGet("{school:guid}/workload"), Authorize(Roles="principal,school_admin")]
    public Task<IActionResult> Workload(Guid school,[FromQuery] Guid termId,CancellationToken cancellation)=>Execute(a=>service.WorkloadAsync(a,school,termId,null,cancellation));
    [HttpPost("{school:guid}/workload"), Authorize(Roles="principal,school_admin")]
    public Task<IActionResult> SaveWorkload(Guid school,WorkloadConfigurationInput input,CancellationToken cancellation)=>Execute(a=>service.WorkloadAsync(a,school,input.TermId,input,cancellation));
    [HttpGet("calendar")]
    public Task<IActionResult> Calendar([FromQuery] Guid? schoolId = null, [FromQuery] DateOnly? from = null, [FromQuery] int days = 7, [FromQuery] Guid? childId = null, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => service.CalendarAsync(a, schoolId, from, days, childId, offset, limit, cancellation));
    [HttpGet("teacher-week"), Authorize(Roles = "teacher")]
    public Task<IActionResult> TeacherWeek([FromQuery] Guid? termId = null, CancellationToken cancellation = default) => Execute(a => service.TeacherWeekAsync(a, termId, cancellation));
}
