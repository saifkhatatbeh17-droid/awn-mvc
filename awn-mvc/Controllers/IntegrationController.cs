using awn_mvc.Authentication;
using awn_mvc.Integrations;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/integrations/{school:guid}"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class IntegrationController(IntegrationService service, ILogger<IntegrationController> logger) : ControllerBase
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
        catch (SqlException e) when (e.Number == 53600)
        {
            return Conflict(new { success = false, message = "نوع البيانات المصدرة إلزامي." });
        }
        catch (SqlException e) when (e.Number == 53601)
        {
            return Conflict(new { success = false, message = "صيغة ملف التصدير إلزامية." });
        }
        catch (SqlException e) when (e.Number == 53602)
        {
            return Conflict(new { success = false, message = "إجمالي الصفوف المستوردة والمرفوضة يتجاوز إجمالي صفوف الملف." });
        }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and <= 52999)
        {
            logger.LogWarning(e, "Integration conflict");
            return Conflict(new { success = false, message = "تعارض مع تعديل متزامن أو قيد قائم. حدّث البيانات وأعد المحاولة." });
        }
        catch (SqlException e)
        {
            logger.LogError(e, "Integration operation failed");
            return StatusCode(503, new { success = false, message = "تعذر إكمال العملية في خدمة التكاملات والتصدير. حاول لاحقاً." });
        }
    }

    [HttpGet("capabilities")]
    public Task<IActionResult> Capabilities(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetCapabilities(a, school, cancellation));

    // 1. Export Jobs & OpenEMIS
    [HttpGet("exports")]
    public Task<IActionResult> Exports(
        Guid school,
        [FromQuery] string? entityType,
        [FromQuery] string? cursor,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetExportJobs(a, school, entityType, cursor, offset, limit, cancellation));

    [HttpPost("exports")]
    public Task<IActionResult> RequestExport(Guid school, RequestExportInput input, CancellationToken cancellation) =>
        Execute(a => service.RequestExportJob(a, school, input, cancellation), 201);

    // 2. Import Jobs & Row Errors
    [HttpGet("imports")]
    public Task<IActionResult> Imports(
        Guid school,
        [FromQuery] string? cursor,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetImportJobs(a, school, cursor, offset, limit, cancellation));

    [HttpGet("imports/{id:guid}/errors")]
    public Task<IActionResult> ImportErrors(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.GetImportErrors(a, school, id, cancellation));

    [HttpPost("imports/preview"), RequestSizeLimit(8 * 1024 * 1024)]
    public Task<IActionResult> PreviewImport(Guid school, PreviewImportInput input, CancellationToken cancellation) =>
        Execute(a => service.PreviewImport(a, school, input, cancellation), 201);

    [HttpPost("imports/{id:guid}/commit")]
    public Task<IActionResult> CommitImport(Guid school, Guid id, CommitImportInput input, CancellationToken cancellation) =>
        Execute(a => service.CommitImport(a, school, id, input, cancellation));

    // 3. Notifications & Delivery
    [HttpGet("notifications")]
    public Task<IActionResult> Notifications(
        Guid school,
        [FromQuery] bool unreadOnly = false,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetMyNotifications(a, school, unreadOnly, cancellation));

    [HttpPost("notifications")]
    public Task<IActionResult> SendNotification(Guid school, SendNotificationInput input, CancellationToken cancellation) =>
        Execute(a => service.SendNotification(a, school, input, cancellation), 201);

    [HttpPost("notifications/read-all")]
    public Task<IActionResult> MarkAllRead(Guid school,CancellationToken cancellation) =>
        Execute(a => service.MarkAllNotificationsAsRead(a,school,cancellation));

    [HttpPost("notifications/{id:guid}/read")]
    public Task<IActionResult> MarkRead(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.MarkNotificationAsRead(a, school, id, cancellation));
}
