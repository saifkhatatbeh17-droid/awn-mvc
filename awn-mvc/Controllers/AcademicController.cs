using awn_mvc.Authentication;
using awn_mvc.AcademicSetup;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/academic"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AcademicController(AcademicService academic, ILogger<AcademicController> logger, IConfiguration configuration, IWebHostEnvironment environment) : ControllerBase
{
    private async Task<IActionResult> Execute(Func<AccountSession, Task<object>> action, int success = 200)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession actor)
            return Unauthorized();
        try
        {
            return StatusCode(success, new
            {
                success = true,
                data = await action(actor)
            });
        }
        catch (AcademicProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) when (e.Number == 52410) { return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." }); }
        catch (SqlException e) when (e.Number is 2601 or 2627) { return Conflict(new { success = false, message = "الرمز أو ترتيب الفصل مسجل بالفعل في هذا النطاق." }); }
        catch (SqlException e) when (e.Number == 547 || e.Number is >= 51000 and <= 52999) { return Conflict(new { success = false, message = "يتعارض التعديل مع العلاقات أو القواعد المعتمدة. راجع السجلات التابعة." }); }
        catch (SqlException e) when (e.Number == 1205) { return Conflict(new { success = false, message = "حدث تعارض متزامن. حدّث البيانات وأعد المحاولة." }); }
        catch (SqlException e) { logger.LogError(e, "Academic database operation failed."); return StatusCode(503, new { success = false, message = "تعذر تأكيد الحفظ الآن. حدّث القائمة قبل إعادة المحاولة." }); }
    }
    [HttpGet("qa-context"), Authorize(Roles = "admin")]
    public IActionResult QaContext()
    {
        if (!environment.IsDevelopment() || !configuration.GetValue<bool>("AcademicQA:Enabled"))
            return NotFound();
        var database = new SqlConnectionStringBuilder(configuration.GetConnectionString("Awn")).InitialCatalog;
        if (!System.Text.RegularExpressions.Regex.IsMatch(database, @"^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$"))
            return NotFound();
        return Ok(new
        {
            success = true,
            data = new
            {
                database
            }
        });
    }
    [HttpGet("schools")]
    public Task<IActionResult> Schools(CancellationToken cancellation) => Execute(actor => academic.SchoolsAsync(actor, cancellation));
    [HttpGet("{schoolId:guid}/{section}")]
    public Task<IActionResult> List(Guid schoolId, string section, [FromQuery] int offset = 0, [FromQuery] int limit = 100, [FromQuery] bool includeArchived = false, CancellationToken cancellation = default)
        => Execute(actor => academic.ListAsync(actor, schoolId, section, offset, limit, includeArchived, cancellation));
    [HttpPost("{schoolId:guid}/{section}")]
    public Task<IActionResult> Create(Guid schoolId, string section, AcademicInput input, CancellationToken cancellation)
        => Execute(async actor => new { id = await academic.SaveAsync(actor, schoolId, section, null, input, cancellation) }, 201);
    [HttpPatch("{schoolId:guid}/{section}/{id:guid}")]
    public Task<IActionResult> Update(Guid schoolId, string section, Guid id, AcademicInput input, CancellationToken cancellation)
        => Execute(async actor => new { id = await academic.SaveAsync(actor, schoolId, section, id, input, cancellation) });
}
