using awn_mvc.Authentication;
using awn_mvc.Health;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/clinic/{school:guid}"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ClinicController(ClinicService service, ILogger<ClinicController> logger) : ControllerBase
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
        catch (SqlException e) when (e.Number == 53400 || e.Number == 53404)
        {
            return Conflict(new { success = false, message = "الطالب المحدد لا ينتمي إلى هذه المدرسة." });
        }
        catch (SqlException e) when (e.Number == 53401)
        {
            return Conflict(new { success = false, message = "تاريخ ووقت زيارة العيادة لا يمكن أن يكون في المستقبل." });
        }
        catch (SqlException e) when (e.Number == 53402)
        {
            return Conflict(new { success = false, message = "يجب توثيق الأعراض أو التشخيص أو الإجراء الطبي المتخذ." });
        }
        catch (SqlException e) when (e.Number == 53403)
        {
            return Conflict(new { success = false, message = "بيانات الاتصال للطوارئ إلزامية في الملف الصحي للطالب." });
        }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and <= 52999)
        {
            logger.LogWarning(e, "Clinic conflict");
            return Conflict(new { success = false, message = "تعارض مع تعديل متزامن أو قيد قائم. حدّث البيانات وأعد المحاولة." });
        }
        catch (SqlException e)
        {
            logger.LogError(e, "Clinic operation failed");
            return StatusCode(503, new { success = false, message = "تعذر إكمال العملية في خدمة العيادة المدرسية. حاول لاحقاً." });
        }
    }

    // 0. Options / Lookups
    [HttpGet("options")]
    public Task<IActionResult> Options(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetOptions(a, school, cancellation));

    // 1. Medical Profiles
    [HttpGet("profiles")]
    public Task<IActionResult> MedicalProfiles(
        Guid school,
        [FromQuery] string? search,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetMedicalProfiles(a, school, search, offset, limit, cancellation));

    [HttpGet("profiles/{studentId:guid}")]
    public Task<IActionResult> StudentMedicalProfile(Guid school, Guid studentId, CancellationToken cancellation) =>
        Execute(a => service.GetStudentMedicalProfile(a, school, studentId, cancellation));

    [HttpPost("profiles")]
    public Task<IActionResult> SaveMedicalProfile(Guid school, MedicalProfileInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveMedicalProfile(a, school, input, cancellation));

    // 2. Encounters & Visits
    [HttpGet("encounters")]
    public Task<IActionResult> Encounters(
        Guid school,
        [FromQuery] Guid? studentId,
        [FromQuery] DateOnly? date,
        [FromQuery] string? cursor,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetEncounters(a, school, studentId, date, cursor, offset, limit, cancellation));

    [HttpPost("encounters")]
    public Task<IActionResult> CreateEncounter(Guid school, CreateClinicEncounterInput input, CancellationToken cancellation) =>
        Execute(a => service.CreateEncounter(a, school, input, cancellation), 201);
}
