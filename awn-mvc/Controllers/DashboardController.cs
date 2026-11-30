using awn_mvc.AccountManagement;
using awn_mvc.Authentication;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class DashboardController(FrontendRuntime runtime, SqlAccountStore accounts, ILogger<DashboardController> logger) : Controller
{
    private IActionResult Show(string role, string view)
    {
        if (runtime.DemoMode)
            return View(view);
        if (User.Identity?.IsAuthenticated != true)
            return Challenge();
        if (!User.IsInRole(role))
            return Forbid();
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession account)
            return Challenge();
        ViewData["Account"] = account;
        return View(view);
    }

    // An admin works only in its departments (migration 070). The IT page belongs to 'it'; the school
    // departments page to every other department. An admin who opens the other page is sent to its own.
    private async Task<(AccountSession? Account, bool It, bool Operations, IActionResult? Problem)> AdminPagesAsync()
    {
        if (User.Identity?.IsAuthenticated != true)
            return (null, false, false, Challenge());
        if (!User.IsInRole("admin"))
            return (null, false, false, Forbid());
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession account)
            return (null, false, false, Challenge());
        try
        {
            await using var connection = accounts.Connect();
            await connection.OpenAsync(HttpContext.RequestAborted);
            var departments = await SqlPermissionGate.DepartmentsAsync(connection, null, account, HttpContext.RequestAborted);
            var all = departments.Contains("all");
            return (account, all || departments.Contains("it"), all || departments.Any(d => d != "it"), null);
        }
        catch (SqlException e)
        {
            logger.LogError(e, "Admin department lookup failed");
            return (null, false, false, StatusCode(503));
        }
    }

    [HttpGet("/admin-dashboard.html")]
    public async Task<IActionResult> Admin()
    {
        if (runtime.DemoMode)
            return View("Admin");
        var (account, it, operations, problem) = await AdminPagesAsync();
        if (problem is not null)
            return problem;
        if (!it)
            return operations ? Redirect("/admin-operations.html") : Forbid();
        ViewData["Account"] = account;
        return View("Admin");
    }
    [HttpGet("/admin-operations.html")]
    public async Task<IActionResult> AdminOperations()
    {
        var (account, it, operations, problem) = await AdminPagesAsync();
        if (problem is not null)
            return problem;
        if (!operations)
            return it ? Redirect("/admin-dashboard.html") : Forbid();
        return View("Operations", account);
    }
    [HttpGet("/principal-dashboard.html")] public IActionResult Principal() => Show("principal", "Principal");
    [HttpGet("/supervisor-dashboard.html")] public IActionResult Supervisor() => Show("supervisor", "Supervisor");
    [HttpGet("/teacher-dashboard.html")] public IActionResult Teacher() => Show("teacher", "Teacher");
    [HttpGet("/student-dashboard.html")] public IActionResult Student() => Show("student", "Student");
    [HttpGet("/parent-dashboard.html")] public IActionResult Parent() => Show("parent", "Parent");
}
