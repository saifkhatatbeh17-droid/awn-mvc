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
public sealed class AuthController(SqlAccountStore accounts, IAntiforgery antiforgery) : ControllerBase
{
    [HttpPost("login"), AllowAnonymous, ValidateAntiForgeryToken, EnableRateLimiting("login")]
    public async Task<IActionResult> Login(LoginRequest request, CancellationToken cancellation)
    {
        AccountSession? session;
        try
        {
            session = await accounts.SignInAsync(request.Username, request.Password, cancellation);
        }
        catch (SqlException) { return StatusCode(503, new { success = false, message = "تعذر الاتصال بخدمة الحسابات. حاول لاحقًا." }); }
        if (session is null)
            return Unauthorized(new
            {
                success = false,
                message = "تعذر تسجيل الدخول. تحقق من بياناتك أو حاول لاحقًا."
            });
        var principal = new ClaimsPrincipal(new ClaimsIdentity(new[]{
            new Claim(ClaimTypes.NameIdentifier,session.Id.ToString()),new Claim(ClaimTypes.Name,session.Username),
            new Claim(ClaimTypes.Role,session.Role),new Claim("awn:sql-role",session.SqlRole),
            new Claim("awn:grant",session.GrantId.ToString()),new Claim("awn:stamp",session.Stamp)
        }, CookieAuthenticationDefaults.AuthenticationScheme));
        await HttpContext.SignInAsync(principal, new AuthenticationProperties { IsPersistent = false, ExpiresUtc = DateTimeOffset.UtcNow.AddMinutes(30), AllowRefresh = false });
        HttpContext.User = principal;
        Response.Headers["X-XSRF-TOKEN"] = antiforgery.GetAndStoreTokens(HttpContext).RequestToken;
        return Ok(new
        {
            success = true,
            data = new
            {
                user = session.PublicUser
            }
        });
    }
    [HttpGet("me"), Authorize]
    public IActionResult Me() => Ok(new { success = true, data = new { user = ((AccountSession)HttpContext.Items[typeof(AccountSession)]!).PublicUser } });

    [HttpPost("logout"), Authorize, ValidateAntiForgeryToken]
    public async Task<IActionResult> Logout()
    {
        await HttpContext.SignOutAsync();
        return NoContent();
    }
}
