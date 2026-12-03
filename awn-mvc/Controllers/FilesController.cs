using awn_mvc.Authentication;
using awn_mvc.Files;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[ApiController, Route("api/files"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class FilesController(PrivateFileService service, ILogger<FilesController> logger) : ControllerBase
{
    private AccountSession Actor => (AccountSession)HttpContext.Items[typeof(AccountSession)]!;
    private async Task<IActionResult> Execute(Func<Task<IActionResult>> action)
    {
        try
        {
            return await action();
        }
        catch (OperationProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) when (e.Number == 52410) { return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." }); }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547) { return Conflict(new { success = false, message = "تعارض مع عملية أخرى. حدّث البيانات." }); }
        catch (Exception e) when (e is SqlException or IOException or UnauthorizedAccessException) { logger.LogError(e, "Private file operation failed"); return StatusCode(503, new { success = false, message = "تعذر تأكيد عملية الملف. حدّث القائمة قبل المحاولة." }); }
    }

    [HttpPost, EnableRateLimiting("files-upload"), RequestSizeLimit(PrivateFileService.MaxSize + 65536), RequestFormLimits(MultipartBodyLengthLimit = PrivateFileService.MaxSize + 65536)]
    public Task<IActionResult> Upload([FromQuery] Guid? schoolId, [FromForm] IFormFile file, CancellationToken cancellation) => Execute(async () => StatusCode(201, new { success = true, data = await service.UploadAsync(Actor, schoolId, file, cancellation) }));
    [HttpGet("{id:guid}")]
    public Task<IActionResult> Download(Guid id, [FromQuery] Guid? schoolId, CancellationToken cancellation) => Execute(async () => { var data = await service.DownloadAsync(Actor, id, schoolId, cancellation); Response.Headers["X-Content-Type-Options"] = "nosniff"; return File(data.Content, data.ContentType, data.Name); });
    [HttpDelete("{id:guid}")]
    public Task<IActionResult> Delete(Guid id, [FromQuery] Guid? schoolId, CancellationToken cancellation) => Execute(async () => { await service.DeleteAsync(Actor, id, schoolId, cancellation); return NoContent(); });
}
