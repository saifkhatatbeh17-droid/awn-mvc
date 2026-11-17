using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Caching.Memory;

namespace awn_mvc.Authentication;

public sealed class SessionValidation(SqlAccountStore accounts, IMemoryCache cache, ILogger<SessionValidation> logger) : CookieAuthenticationEvents
{
    // A dashboard opens many parallel API calls; reuse one SQL check for a few seconds.
    // Revocation stays immediate because MemoryTicketStore.RevokeUser deletes the ticket itself.
    private static readonly TimeSpan Reuse = TimeSpan.FromSeconds(5);

    public override async Task ValidatePrincipal(CookieValidatePrincipalContext context)
    {
        AccountSession? session = null;
        if (Guid.TryParse(context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
            && Guid.TryParse(context.Principal?.FindFirstValue("awn:grant"), out var grant))
        {
            var key = $"awn-session-check:{id}:{grant}:{context.Principal?.FindFirstValue("awn:stamp")}";
            if (!cache.TryGetValue(key, out session))
            {
                try
                {
                    session = await accounts.RefreshAsync(id, grant, context.HttpContext.RequestAborted);
                    if (session is not null)
                        cache.Set(key, session, Reuse);
                }
                catch (SqlException) { logger.LogWarning("SQL account validation was unavailable; access denied."); }
            }
        }
        if (session is null || session.Stamp != context.Principal?.FindFirstValue("awn:stamp") || session.Role != context.Principal.FindFirstValue(ClaimTypes.Role))
        {
            context.RejectPrincipal();
            await context.HttpContext.SignOutAsync();
            return;
        }
        context.HttpContext.Items[typeof(AccountSession)] = session;
    }
    public override Task RedirectToLogin(RedirectContext<CookieAuthenticationOptions> context)
    {
        if (context.Request.Path.StartsWithSegments("/api"))
        {
            context.Response.StatusCode = 401;
            return Task.CompletedTask;
        }
        context.Response.Redirect("/index.html");
        return Task.CompletedTask;
    }
    public override Task RedirectToAccessDenied(RedirectContext<CookieAuthenticationOptions> context)
    {
        context.Response.StatusCode = 403;
        return Task.CompletedTask;
    }
}
