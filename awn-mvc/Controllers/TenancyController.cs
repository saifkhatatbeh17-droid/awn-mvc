using awn_mvc.Authentication;
using awn_mvc.Platform;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/tenancy"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class TenancyController(TenancyService service, ILogger<TenancyController> logger) : ControllerBase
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
        catch (SqlException e) when (e.Number == 52305)
        {
            return Conflict(new { success = false, message = "تجاوزت المؤسسة الحد الأقصى للطاقة الاستيعابية المصرح بها في الترخيص (عدد المدارس أو عدد الطلاب)." });
        }
        catch (SqlException e) when (e.Number == 53500)
        {
            return Conflict(new { success = false, message = "رمز الدولة يجب أن يتكون من حرفين ISO كبيرين (مثل JO, SA, AE)." });
        }
        catch (SqlException e) when (e.Number == 53501)
        {
            return Conflict(new { success = false, message = "رمز المؤسسة إلزامي وغير صالح." });
        }
        catch (SqlException e) when (e.Number == 53502)
        {
            return Conflict(new { success = false, message = "المدرسة يجب أن تتبع لمؤسسة معتمدة مسجلة." });
        }
        catch (SqlException e) when (e.Number == 53503)
        {
            return Conflict(new { success = false, message = "المنطقة الزمنية للمدرسة إلزامية." });
        }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and <= 52999)
        {
            logger.LogWarning(e, "Tenancy conflict");
            return Conflict(new { success = false, message = "تعارض مع تعديل متزامن أو قيد قائم (مثل تكرار رمز المؤسسة أو المدرسة). حدّث البيانات وأعد المحاولة." });
        }
        catch (SqlException e)
        {
            logger.LogError(e, "Tenancy operation failed");
            return StatusCode(503, new { success = false, message = "تعذر إكمال العملية في خدمة إدارة المنصة والتراخيص. حاول لاحقاً." });
        }
    }

    // 1. Overview
    [HttpGet("overview")]
    public Task<IActionResult> Overview(CancellationToken cancellation) =>
        Execute(a => service.GetPlatformOverview(a, cancellation));

    // 2. Organizations
    [HttpGet("organizations")]
    public Task<IActionResult> Organizations(
        [FromQuery] string? status,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetOrganizations(a, status, offset, limit, cancellation));

    [HttpPost("organizations")]
    public Task<IActionResult> SaveOrganization(OrganizationInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveOrganization(a, input, cancellation));

    // 3. Schools
    [HttpGet("schools")]
    public Task<IActionResult> Schools(
        [FromQuery] Guid? organizationId,
        [FromQuery] string? status,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetSchools(a, organizationId, status, offset, limit, cancellation));

    [HttpPost("schools")]
    public Task<IActionResult> SaveSchool(SchoolInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveSchool(a, input, cancellation));

    // 4. Licenses & Plans
    [HttpGet("plans")]
    public Task<IActionResult> LicensePlans(CancellationToken cancellation) =>
        Execute(a => service.GetLicensePlans(a, cancellation));

    [HttpPost("plans")]
    public Task<IActionResult> SaveLicensePlan(LicensePlanInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveLicensePlan(a, input, cancellation), 201);

    [HttpGet("licenses")]
    public Task<IActionResult> OrganizationLicenses([FromQuery] Guid? organizationId, CancellationToken cancellation) =>
        Execute(a => service.GetOrganizationLicenses(a, organizationId, cancellation));

    [HttpPost("licenses")]
    public Task<IActionResult> AssignLicense(AssignLicenseInput input, CancellationToken cancellation) =>
        Execute(a => service.AssignLicense(a, input, cancellation), 201);
}
