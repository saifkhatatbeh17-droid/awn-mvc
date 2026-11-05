using awn_mvc.Authentication;
using Microsoft.AspNetCore.Mvc;

namespace awn_mvc.Controllers;

[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class DashboardController(FrontendRuntime runtime) : Controller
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
    [HttpGet("/admin-dashboard.html")] public IActionResult Admin() => Show("admin", "Admin");
    [HttpGet("/platform_owner-dashboard.html")] public IActionResult PlatformOwner() => Operations("platform_owner");
    [HttpGet("/operations-dashboard.html")]
    public IActionResult OperationsPortal()
    {
        if (User.Identity?.IsAuthenticated != true)
            return Challenge();
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession account)
            return Challenge();
        if (!AccountRules.IsOperationsRole(account.Role))
            return Forbid();
        ViewData["Account"] = account;
        return View("Operations", account);
    }
    [HttpGet("/{role}-dashboard.html")]
    public IActionResult Operations(string role)
    {
        if (role is not ("platform_owner" or "school_admin" or "organization_owner" or "finance_officer" or "hr_officer" or "payroll_officer" or "admissions_officer" or "receptionist" or "service_staff" or "clinic_staff" or "transport_officer"))
            return NotFound();
        if (User.Identity?.IsAuthenticated != true)
            return Challenge();
        if (!User.IsInRole(role))
            return Forbid();
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession account)
            return Challenge();
        if (AccountRules.IsOperationsRole(role))
            return LocalRedirect("~/operations-dashboard.html");
        ViewData["Account"] = account;
        return View("Operations", account);
    }
    [HttpGet("/principal-dashboard.html")] public IActionResult Principal() => Show("principal", "Principal");
    [HttpGet("/supervisor-dashboard.html")] public IActionResult Supervisor() => Show("supervisor", "Supervisor");
    [HttpGet("/teacher-dashboard.html")] public IActionResult Teacher() => Show("teacher", "Teacher");
    [HttpGet("/student-dashboard.html")] public IActionResult Student() => Show("student", "Student");
    [HttpGet("/parent-dashboard.html")] public IActionResult Parent() => Show("parent", "Parent");
}
