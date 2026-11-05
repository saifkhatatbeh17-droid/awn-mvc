using System.ComponentModel.DataAnnotations;
using System.Security.Cryptography;
using System.Text;

namespace awn_mvc.Authentication;

public sealed record LoginRequest(
    [Required, StringLength(120)] string Username,
    [Required, StringLength(1024)] string Password);

public sealed record Account(Guid Id, string Username, string Name, string Hash, string? Scheme,
    string Status, int FailedCount, DateTime? LockedUntil);

public sealed record AccountSession(Guid Id, string Username, string Name, string Role, string SqlRole,
    Guid GrantId, Guid? OrganizationId, Guid? SchoolId, string? Organization, string? School, string Stamp)
{
    public object PublicUser => new { Id, Username, Name, Role, Organization, School, OrganizationId, SchoolId, IsActive = true };
}

public sealed class FrontendRuntime(IWebHostEnvironment environment, IConfiguration configuration)
{
    public bool DemoMode => environment.IsDevelopment() && configuration.GetValue<bool>("Frontend:DemoMode");
}

public static class AccountRules
{
    public const string Scheme = "AspNetCore.Identity.V3";
    public static string Normalize(string username) => username.Trim().Normalize(NormalizationForm.FormKC).ToUpperInvariant();
    public static string Stamp(string hash) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(hash)));
    public static bool IsOperationsRole(string role) => role is "school_admin" or "hr_officer" or "admissions_officer" or "finance_officer" or "payroll_officer" or "receptionist" or "service_staff" or "clinic_staff" or "transport_officer";
    public static bool TrySchoolToday(string zone, out DateOnly today)
    {
        try
        {
            today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById(zone)));
            return true;
        }
        catch (TimeZoneNotFoundException) { today = default; return false; }
        catch (InvalidTimeZoneException) { today = default; return false; }
    }
    public static string? UiRole(string sqlRole) => sqlRole switch
    {
        "platform_owner" or "admin" => sqlRole,
        "principal" or "supervisor" or "teacher" or "student" or "parent" or "school_admin" or "organization_owner" or "finance_officer" or "hr_officer" or "payroll_officer" or "admissions_officer" or "receptionist" or "service_staff" or "clinic_staff" or "transport_officer" => sqlRole,
        _ => null
    };
}
