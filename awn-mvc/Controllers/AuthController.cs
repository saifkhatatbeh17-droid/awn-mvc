using System.Security.Claims;
using awn_mvc.Authentication;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/auth")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AuthController(SqlAccountStore accounts, IAntiforgery antiforgery, MemoryTicketStore tickets, LoginFailureThrottle failures, awn_mvc.AccountManagement.AdminAccountManagement management) : ControllerBase
{
    /// <summary>Forgotten password: files a request for the school's IT admins. Every username gets the same answer,
    /// so the page cannot be used to learn which accounts exist.</summary>
    [HttpPost("password-help"), AllowAnonymous, ValidateAntiForgeryToken, EnableRateLimiting("password-help")]
    public async Task<IActionResult> PasswordHelp(PasswordHelpRequestInput request, CancellationToken cancellation)
    {
        try { await management.RequestPasswordHelpAsync(request.Username, cancellation); }
        catch (SqlException) { return StatusCode(503, new { success = false, message = "تعذر إرسال الطلب الآن. حاول لاحقًا." }); }
        return Accepted(new { success = true, data = new { sent = true } });
    }

    [HttpPost("login"), AllowAnonymous, ValidateAntiForgeryToken, EnableRateLimiting("login")]
    public async Task<IActionResult> Login(LoginRequest request, CancellationToken cancellation)
    {
        var client = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        if (failures.IsBlocked(client))
            return StatusCode(429, new { success = false, message = "محاولات دخول فاشلة كثيرة من هذه الشبكة. انتظر بضع دقائق ثم حاول مجددًا." });
        AccountSession? session;
        try
        {
            session = await accounts.SignInAsync(request.Username, request.Password, cancellation);
        }
        catch (SqlException) { return StatusCode(503, new { success = false, message = "تعذر الاتصال بخدمة الحسابات. حاول لاحقًا." }); }
        if (session is null)
            failures.RecordFailure(client);
        if (session is null)
            return Unauthorized(new
            {
                success = false,
                message = "تعذر تسجيل الدخول. تحقق من بياناتك أو حاول لاحقًا."
            });
        await IssueCookieAsync(session);
        return Ok(new
        {
            success = true,
            data = new
            {
                user = session.PublicUser
            }
        });
    }
    private async Task IssueCookieAsync(AccountSession session)
    {
        var principal = new ClaimsPrincipal(new ClaimsIdentity(new[]{
            new Claim(ClaimTypes.NameIdentifier,session.Id.ToString()),new Claim(ClaimTypes.Name,session.Username),
            new Claim(ClaimTypes.Role,session.Role),new Claim("awn:sql-role",session.SqlRole),
            new Claim("awn:grant",session.GrantId.ToString()),new Claim("awn:stamp",session.Stamp)
        }, CookieAuthenticationDefaults.AuthenticationScheme));
        await HttpContext.SignInAsync(principal, new AuthenticationProperties { IsPersistent = false, AllowRefresh = true, IssuedUtc = DateTimeOffset.UtcNow });
        HttpContext.User = principal;
        Response.Headers["X-XSRF-TOKEN"] = antiforgery.GetAndStoreTokens(HttpContext).RequestToken;
    }

    /// <summary>Self-service password change. Other sessions of the account end because the credential stamp changes.</summary>
    [HttpPost("password"), Authorize, ValidateAntiForgeryToken, EnableRateLimiting("password")]
    public async Task<IActionResult> ChangePassword(PasswordChangeRequest request, CancellationToken cancellation)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession current)
            return Unauthorized();
        AccountSession? renewed;
        try
        {
            if (await accounts.ChangePasswordAsync(current.Id, request.CurrentPassword, request.NewPassword, cancellation) is string problem)
                return BadRequest(new { success = false, message = problem });
            renewed = await accounts.RefreshAsync(current.Id, current.GrantId, cancellation);
        }
        catch (SqlException) { return StatusCode(503, new { success = false, message = "تعذر الاتصال بخدمة الحسابات. لم تتغير كلمة المرور." }); }
        tickets.RevokeUser(current.Id);
        if (renewed is null)
        {
            await HttpContext.SignOutAsync();
            return Ok(new { success = true, data = new { signedOut = true } });
        }
        await IssueCookieAsync(renewed);
        return Ok(new { success = true, data = new { user = renewed.PublicUser } });
    }

    [HttpGet("me"), Authorize]
    public IActionResult Me() => Ok(new { success = true, data = new { user = ((AccountSession)HttpContext.Items[typeof(AccountSession)]!).PublicUser } });

    public sealed record PasswordHelpRequestInput(string? Username);

    [HttpPost("logout"), Authorize, ValidateAntiForgeryToken]
    public async Task<IActionResult> Logout()
    {
        await HttpContext.SignOutAsync();
        return NoContent();
    }
}
