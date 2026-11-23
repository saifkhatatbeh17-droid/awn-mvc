using awn_mvc.Finance;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

/// <summary>Public endpoints behind the QR code printed on payment receipts.</summary>
[AllowAnonymous, EnableRateLimiting("public-verify"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ReceiptVerificationController(FinanceService finance, ILogger<ReceiptVerificationController> logger) : Controller
{
    [HttpGet("/api/receipts/verify/{id:guid}/{token}")]
    public async Task<IActionResult> Check(Guid id, string token, CancellationToken cancellation)
    {
        try { return Ok(new { success = true, data = await finance.VerifyReceipt(id, token, cancellation) }); }
        catch (SqlException e) { logger.LogError(e, "Receipt verification unavailable"); return StatusCode(503, new { success = false, message = "تعذر التحقق الآن. حاول لاحقًا." }); }
    }

    [HttpGet("/receipts/verify/{id:guid}/{token}")]
    public async Task<IActionResult> Verify(Guid id, string token, CancellationToken cancellation)
    {
        Response.Headers["Referrer-Policy"] = "no-referrer";
        try { return View("~/Views/Finance/VerifyReceipt.cshtml", System.Text.Json.JsonSerializer.SerializeToElement(await finance.VerifyReceipt(id, token, cancellation))); }
        catch (SqlException e) { logger.LogError(e, "Receipt verification page unavailable"); return StatusCode(503, "تعذر التحقق الآن. حاول لاحقًا."); }
    }
}
