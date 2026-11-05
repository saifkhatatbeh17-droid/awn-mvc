using System.Data;
using System.Security.Claims;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Controllers;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)] public sealed record AccountContextInput(Guid GrantId);
[ApiController, Route("api/auth/contexts"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AccountContextController(SqlAccountStore accounts, IAntiforgery antiforgery, ILogger<AccountContextController> logger) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List(CancellationToken cancellation)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession actor)
            return Unauthorized();
        try
        {
            await using var c = accounts.Connect();
            await c.OpenAsync(cancellation);
            await using var cmd = new SqlCommand("SELECT TOP(100) UserRoleId FROM security.UserRole WHERE UserId=@u AND Status='active' AND ValidFrom<=SYSUTCDATETIME() AND(ValidTo IS NULL OR ValidTo>SYSUTCDATETIME()) ORDER BY UserRoleId;", c);
            cmd.Parameters.Add("@u", SqlDbType.UniqueIdentifier).Value = actor.Id;
            var ids = new List<Guid>();
            await using (var r = await cmd.ExecuteReaderAsync(cancellation))
                while (await r.ReadAsync(cancellation))
                    ids.Add(r.GetGuid(0));
            var records = new List<object>();
            foreach (var id in ids)
            {
                var s = await accounts.RefreshAsync(actor.Id, id, cancellation);
                if (s is not null)
                    records.Add(new
                    {
                        grantId = s.GrantId,
                        role = s.Role,
                        sqlRole = s.SqlRole,
                        schoolId = s.SchoolId,
                        school = s.School,
                        organization = s.Organization
                    });
            }
            return Ok(new
            {
                success = true,
                data = new
                {
                    currentGrantId = actor.GrantId,
                    records
                }
            });
        }
        catch (SqlException e) { logger.LogError(e, "Account context lookup failed"); return StatusCode(503, new { success = false, message = "تعذر تحميل أدوار الحساب." }); }
    }
    [HttpPost]
    public async Task<IActionResult> Switch(AccountContextInput input, CancellationToken cancellation)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession actor)
            return Unauthorized();
        AccountSession? s;
        try
        {
            s = await accounts.RefreshAsync(actor.Id, input.GrantId, cancellation);
        }
        catch (SqlException e) { logger.LogError(e, "Account context switch failed"); return StatusCode(503, new { success = false, message = "تعذر تبديل مساحة العمل." }); }
        if (s is null)
            return NotFound(new
            {
                success = false,
                message = "الدور أو المدرسة غير متاحين لهذا الحساب."
            });
        var principal = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.NameIdentifier, s.Id.ToString()), new Claim(ClaimTypes.Name, s.Username), new Claim(ClaimTypes.Role, s.Role), new Claim("awn:sql-role", s.SqlRole), new Claim("awn:grant", s.GrantId.ToString()), new Claim("awn:stamp", s.Stamp) }, CookieAuthenticationDefaults.AuthenticationScheme));
        await HttpContext.SignOutAsync();
        await HttpContext.SignInAsync(principal, new AuthenticationProperties { IsPersistent = false, ExpiresUtc = DateTimeOffset.UtcNow.AddMinutes(30), AllowRefresh = false });
        HttpContext.User = principal;
        Response.Headers["X-XSRF-TOKEN"] = antiforgery.GetAndStoreTokens(HttpContext).RequestToken;
        return Ok(new
        {
            success = true,
            data = new
            {
                user = s.PublicUser
            }
        });
    }
}
