using Microsoft.AspNetCore.Mvc;
namespace awn_mvc.Controllers;

[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class HomeController : Controller
{
    [HttpGet("/")]
    [HttpGet("/index.html")]
    public IActionResult Index() => View();

    [HttpGet("/about.html")]
    public IActionResult About() => View();

    [HttpGet("/Home/Index")]
    public IActionResult IndexAlias() => LocalRedirect("~/index.html");

    [HttpGet("/Home/About")]
    public IActionResult AboutAlias() => LocalRedirect("~/about.html");

    [Route("/Home/Error")]
    public IActionResult Error()
    {
        Response.StatusCode = 500;
        return View();
    }
}
