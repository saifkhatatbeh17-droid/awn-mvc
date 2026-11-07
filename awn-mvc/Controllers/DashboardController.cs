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
    [HttpGet("/admin-operations.html")]
    public IActionResult AdminOperations()
    {
        if (User.Identity?.IsAuthenticated != true)
            return Challenge();
        if (!User.IsInRole("admin"))
            return Forbid();
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession account)
            return Challenge();
        return View("Operations", account);
    }
    [HttpGet("/principal-dashboard.html")] public IActionResult Principal() => Show("principal", "Principal");
    [HttpGet("/supervisor-dashboard.html")] public IActionResult Supervisor() => Show("supervisor", "Supervisor");
    [HttpGet("/teacher-dashboard.html")] public IActionResult Teacher() => Show("teacher", "Teacher");
    [HttpGet("/student-dashboard.html")] public IActionResult Student() => Show("student", "Student");
    [HttpGet("/parent-dashboard.html")] public IActionResult Parent() => Show("parent", "Parent");
}
