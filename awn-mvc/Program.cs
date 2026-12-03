using awn_mvc.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using System.Threading.RateLimiting;

var builder = WebApplication.CreateBuilder(args);
if (builder.Environment.IsDevelopment())
{
    // Local convenience only: read the assistant key from a .env file in the project or repository root.
    var local = new Dictionary<string, string?>();
    foreach (var path in new[] { Path.Combine(builder.Environment.ContentRootPath, "..", ".env"), Path.Combine(builder.Environment.ContentRootPath, ".env") })
    {
        if (!File.Exists(path))
            continue;
        foreach (var line in File.ReadAllLines(path))
        {
            var trimmed = line.Trim();
            var index = trimmed.IndexOf('=');
            if (trimmed.StartsWith('#') || index < 1)
                continue;
            var key = trimmed[..index].Trim();
            var value = trimmed[(index + 1)..].Trim().Trim('"', '\'');
            if (key is "GEMINI_API_KEY" or "SmartAssistant__ApiKey" && value.Length > 0 && !value.StartsWith("ضع_", StringComparison.Ordinal))
                local[key == "GEMINI_API_KEY" ? "GEMINI_API_KEY" : "SmartAssistant:ApiKey"] = value;
        }
    }
    // Environment variables and User Secrets keep priority over the .env file.
    builder.Configuration.Sources.Insert(0, new Microsoft.Extensions.Configuration.Memory.MemoryConfigurationSource { InitialData = local });
}
builder.Services.AddControllersWithViews()
    .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new awn_mvc.SchoolOperations.UtcDateTimeJsonConverter()));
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
builder.Services.AddScoped<awn_mvc.AcademicSetup.YearEndService>();
builder.Services.AddScoped<awn_mvc.Transport.TransportService>();
builder.Services.AddScoped<awn_mvc.Health.ClinicService>();
builder.Services.AddScoped<awn_mvc.Platform.TenancyService>();
builder.Services.AddScoped<awn_mvc.Integrations.IntegrationService>();
builder.Services.AddSingleton<FrontendRuntime>();
builder.Services.AddSingleton<SqlAccountStore>();
builder.Services.AddScoped<awn_mvc.AccountManagement.AdminAccountManagement>();
builder.Services.Configure<PasswordHasherOptions>(options => options.IterationCount = 210_000);
builder.Services.AddSingleton<IPasswordHasher<Account>, PasswordHasher<Account>>();
builder.Services.AddMemoryCache();
// Certificate and receipt QR tokens are encrypted with Data Protection. Production installs must keep the
// key ring in a fixed, backed-up folder; otherwise a restart or move would make printed QR codes unreadable.
var dataProtection = builder.Services.AddDataProtection();
var keysPath = builder.Configuration["DataProtection:KeysPath"];
if (!string.IsNullOrWhiteSpace(keysPath))
{
    dataProtection.SetApplicationName("Awn").PersistKeysToFileSystem(new DirectoryInfo(keysPath));
    if (OperatingSystem.IsWindows())
        dataProtection.ProtectKeysWithDpapi(protectToLocalMachine: true);
}
else if (!builder.Environment.IsDevelopment())
    throw new InvalidOperationException("Set DataProtection:KeysPath to a persistent, backed-up folder before running Awn outside Development.");
builder.Services.AddScoped<awn_mvc.SmartAssistant.IAssistantAccess, awn_mvc.SmartAssistant.SqlAssistantAccess>();
builder.Services.AddHttpClient<awn_mvc.SmartAssistant.OpenAiAssistant>(client => client.Timeout = TimeSpan.FromSeconds(55));
builder.Services.AddSingleton<MemoryTicketStore>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<LoginFailureThrottle>();
builder.Services.AddScoped<SessionValidation>();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
{
    options.Cookie.Name = "Awn.Session";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Strict;
    options.Cookie.SecurePolicy = builder.Environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
    options.ExpireTimeSpan = TimeSpan.FromMinutes(Math.Clamp(builder.Configuration.GetValue("Session:IdleMinutes", 30), 1, 480));
    // Idle sessions end after 30 minutes; an active user's session renews. SessionValidation caps a sign-in at 12 hours.
    options.SlidingExpiration = true;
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
    // H1: a whole school signs in from one public address. This cap only protects the server;
    // failed attempts per address are limited by LoginFailureThrottle and per account by the lockout.
    options.AddPolicy("login", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 600, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
    options.AddPolicy("password", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value ?? context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
    // Password help is anonymous and writes a row; a few requests a minute per address is plenty for a school.
    options.AddPolicy("password-help", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
    options.AddPolicy("public-verify", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
    // Uploads write to disk and the database; a person never needs more than a few a minute.
    options.AddPolicy("files-upload", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value ?? context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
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
    // Every school installation needs this in Production. It is a terminal command, never an endpoint,
    // and InitialAdminSetup refuses once any account exists.
    var index = Array.IndexOf(args, "--create-initial-admin");
    if (index + 1 >= args.Length)
        throw new ArgumentException("Specify the initial admin username.");
    using var scope = app.Services.CreateScope();
    await InitialAdminSetup.RunAsync(scope.ServiceProvider, args[index + 1]);
    return;
}
// Behind a reverse proxy every request comes from the proxy's address, so the per-address sign-in limits would
// count the whole school as one client. ReverseProxy:KnownProxies lists the proxies whose X-Forwarded-For is trusted;
// with none configured the header is ignored, so a client cannot fake its address.
var knownProxies = app.Configuration.GetSection("ReverseProxy:KnownProxies").Get<string[]>() ?? [];
if (knownProxies.Length > 0)
{
    var forwarded = new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto, ForwardLimit = 1 };
    forwarded.KnownProxies.Clear();
    forwarded.KnownIPNetworks.Clear();
    foreach (var proxy in knownProxies)
        forwarded.KnownProxies.Add(System.Net.IPAddress.Parse(proxy));
    app.UseForwardedHeaders(forwarded);
}
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
    app.UseHsts();
    app.UseHttpsRedirection();
}
// Only the demo pages load a script from a CDN (SweetAlert from jsdelivr); a school's install allows no external script.
var demoScriptSources = app.Services.GetRequiredService<FrontendRuntime>().DemoMode ? " https://cdn.jsdelivr.net" : "";
app.Use((context, next) =>
{
    var headers = context.Response.Headers;
    headers["X-Content-Type-Options"] = "nosniff";
    headers["X-Frame-Options"] = "DENY";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()";
    headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self' 'unsafe-inline'" + demoScriptSources + "; " +
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com; " +
        "img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
    return next();
});
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = context => context.Context.Response.Headers.CacheControl = app.Environment.IsDevelopment() ? "no-store" : "no-cache, must-revalidate"
});
app.UseRouting();
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();
// An account holding a temporary password may only load the dashboard shell (which opens the change dialog),
// read itself, change the password or sign out. Every other authenticated page or API is refused.
app.Use(async (context, next) =>
{
    var path = context.Request.Path;
    var shell = path == "/" || (path.Value?.EndsWith(".html", StringComparison.OrdinalIgnoreCase) ?? false)
        || path.StartsWithSegments("/api/auth") || path.StartsWithSegments("/Home")
        || path.StartsWithSegments("/receipts/verify") || path.StartsWithSegments("/certificates/verify")
        || path.StartsWithSegments("/api/receipts/verify") || path.StartsWithSegments("/api/certificates/verify");
    if (!shell && context.Items[typeof(awn_mvc.Authentication.AccountSession)] is awn_mvc.Authentication.AccountSession { MustChangePassword: true })
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        if (path.StartsWithSegments("/api"))
            await context.Response.WriteAsJsonAsync(new { success = false, code = "PASSWORD_CHANGE_REQUIRED", message = "غيّر كلمة المرور المؤقتة قبل متابعة العمل." });
        else
            await context.Response.WriteAsync("غيّر كلمة المرور المؤقتة من لوحة التحكم قبل فتح هذه الصفحة.");
        return;
    }
    await next();
});
app.MapControllers();
app.Run();




