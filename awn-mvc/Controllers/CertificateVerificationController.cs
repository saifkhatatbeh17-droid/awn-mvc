using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;
using awn_mvc.Grading;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[AllowAnonymous, EnableRateLimiting("public-verify"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class CertificateVerificationController(GradingService grading, ILogger<CertificateVerificationController> logger) : Controller
{
    [HttpGet("/api/certificates/verify/{id:guid}/{token}")]
    public async Task<IActionResult> Check(Guid id, string token, CancellationToken cancellation)
    {
        try
        {
            return Ok(new
            {
                success = true,
                data = await grading.VerifyCertificate(id, token, cancellation)
            });
        }
        catch (SqlException e) { logger.LogError(e, "Certificate verification unavailable"); return StatusCode(503, new { success = false, message = "تعذر التحقق الآن. حاول لاحقًا." }); }
    }
    [HttpGet("/certificates/verify/{id:guid}/{token}")]
    public async Task<IActionResult> Verify(Guid id, string token, CancellationToken cancellation)
    {
        Response.Headers["Referrer-Policy"] = "no-referrer";
        try
        {
            return View("~/Views/Grading/Verify.cshtml", System.Text.Json.JsonSerializer.SerializeToElement(await grading.VerifyCertificate(id, token, cancellation)));
        }
        catch (SqlException e) { logger.LogError(e, "Certificate verification page unavailable"); return StatusCode(503, "تعذر التحقق الآن. حاول لاحقًا."); }
    }
}
