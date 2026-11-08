using awn_mvc.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using System.Threading.RateLimiting;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddControllersWithViews();
builder.Services.AddScoped<awn_mvc.SchoolOperations.HomeroomService>();
builder.Services.AddScoped<awn_mvc.Files.PrivateFileService>();
builder.Services.AddScoped<awn_mvc.AccountManagement.AccountAccessService>();
builder.Services.AddScoped<awn_mvc.Planning.PlanningService>();
builder.Services.AddScoped<awn_mvc.Leaves.LeaveService>();
builder.Services.AddScoped<awn_mvc.Supervision.SupervisionService>();
builder.Services.AddScoped<awn_mvc.Attendance.AttendanceService>();
builder.Services.AddScoped<awn_mvc.AcademicSetup.AcademicService>();
builder.Services.AddScoped<awn_mvc.PeopleManagement.PeopleService>();
builder.Services.AddScoped<awn_mvc.Enrollments.EnrollmentService>();
builder.Services.AddScoped<awn_mvc.SchoolLinks.SchoolLinksService>();
builder.Services.AddScoped<awn_mvc.Timetables.TimetableService>();
builder.Services.AddScoped<awn_mvc.Finance.FinanceService>();
builder.Services.AddScoped<awn_mvc.Assessment.QuestionBankService>();
builder.Services.AddScoped<awn_mvc.Assessment.ExamService>();
builder.Services.AddScoped<awn_mvc.Learning.LearningService>();
builder.Services.AddScoped<awn_mvc.Grading.GradingService>();
builder.Services.AddScoped<awn_mvc.Behavior.BehaviorService>();
builder.Services.AddScoped<awn_mvc.Communication.CommunicationService>();
builder.Services.AddScoped<awn_mvc.HR.PayrollService>();
builder.Services.AddScoped<awn_mvc.Admissions.AdmissionsService>();
builder.Services.AddScoped<awn_mvc.Integrations.IntegrationService>();
builder.Services.AddSingleton<FrontendRuntime>();
builder.Services.AddSingleton<SqlAccountStore>();
builder.Services.AddScoped<awn_mvc.AccountManagement.AdminAccountManagement>();
builder.Services.Configure<PasswordHasherOptions>(options => options.IterationCount = 210_000);
builder.Services.AddSingleton<IPasswordHasher<Account>, PasswordHasher<Account>>();
builder.Services.AddMemoryCache();
builder.Services.AddScoped<awn_mvc.SmartAssistant.IAssistantAccess, awn_mvc.SmartAssistant.SqlAssistantAccess>();
builder.Services.AddHttpClient<awn_mvc.SmartAssistant.OpenAiAssistant>(client => client.Timeout = TimeSpan.FromSeconds(55));
builder.Services.AddSingleton<MemoryTicketStore>();
builder.Services.AddScoped<SessionValidation>();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
{
    options.Cookie.Name = "Awn.Session";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Strict;
    options.Cookie.SecurePolicy = builder.Environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
    options.ExpireTimeSpan = TimeSpan.FromMinutes(30);
    options.SlidingExpiration = false;
    options.LoginPath = "/index.html";
    options.EventsType = typeof(SessionValidation);
});
builder.Services.AddOptions<CookieAuthenticationOptions>(CookieAuthenticationDefaults.AuthenticationScheme)
    .Configure<MemoryTicketStore>((options, store) => options.SessionStore = store);
builder.Services.AddAuthorization();
builder.Services.AddAntiforgery(options =>
{
    options.HeaderName = "X-XSRF-TOKEN";
    options.Cookie.Name = "Awn.Antiforgery";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Strict;
    options.Cookie.SecurePolicy = builder.Environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
});
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
    options.AddPolicy("login", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
    options.AddPolicy("smart-assistant", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value ?? context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 6, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
});
var app = builder.Build();
if (args.Contains("--set-account-passwords"))
{
    if (!app.Environment.IsDevelopment())
        throw new InvalidOperationException("Password setup is a local Development CLI operation only.");
    using var scope = app.Services.CreateScope();
    await SetAccountPasswords.RunAsync(scope.ServiceProvider);
    return;
}
if (args.Contains("--create-initial-admin"))
{
    if (!app.Environment.IsDevelopment())
        throw new InvalidOperationException("Initial setup is a local Development CLI operation only.");
    var index = Array.IndexOf(args, "--create-initial-admin");
    if (index + 1 >= args.Length)
        throw new ArgumentException("Specify the initial admin username.");
    using var scope = app.Services.CreateScope();
    await InitialAdminSetup.RunAsync(scope.ServiceProvider, args[index + 1]);
    return;
}
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
    app.UseHsts();
    app.UseHttpsRedirection();
}
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = context => context.Context.Response.Headers.CacheControl = app.Environment.IsDevelopment() ? "no-store" : "no-cache, must-revalidate"
});
app.UseRouting();
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();
app.MapControllers();
app.Run();




