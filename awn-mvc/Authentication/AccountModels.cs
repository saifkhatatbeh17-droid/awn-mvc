using System.ComponentModel.DataAnnotations;
using System.Security.Cryptography;
using System.Text;

namespace awn_mvc.Authentication;

public sealed record LoginRequest(
    [Required, StringLength(120)] string Username,
    [Required, StringLength(1024)] string Password);

public sealed record Account(Guid Id, string Username, string Name, string Hash, string? Scheme,
    string Status, int FailedCount, DateTime? LockedUntil, bool MustChangePassword = false);

public sealed record AccountSession(Guid Id, string Username, string Name, string Role, string SqlRole,
    Guid GrantId, Guid? OrganizationId, Guid? SchoolId, string? Organization, string? School, string Stamp, bool MustChangePassword = false,
    string? TimeZone = null, IReadOnlyList<string>? Departments = null)
{
    // Departments tell the pages where an admin belongs (migration 070). The server still decides every request.
    public object PublicUser => new { Id, Username, Name, Role, Organization, School, OrganizationId, SchoolId, TimeZone, IsActive = true, MustChangePassword, Departments = Departments ?? [] };
}

public sealed record PasswordChangeRequest(
    [Required, StringLength(1024)] string CurrentPassword,
    [Required, StringLength(128)] string NewPassword);

public static class PasswordRules
{
    public const int MinimumLength = 10;
    // Unambiguous characters only, so a temporary password can be read aloud or printed.
    private const string Letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
    private const string Digits = "23456789";
    private const string Symbols = "@#%+=?";

    public static string? Problem(string password, string username)
    {
        if (password.Length < MinimumLength)
            return $"كلمة المرور يجب ألا تقل عن {MinimumLength} أحرف.";
        if (password.Length > 128)
            return "كلمة المرور أطول من المسموح.";
        if (!password.Any(char.IsLetter) || !password.Any(char.IsDigit))
            return "كلمة المرور يجب أن تحتوي على حروف وأرقام معًا.";
        if (password.Distinct().Count() < 5)
            return "كلمة المرور ضعيفة؛ استخدم أحرفًا متنوعة.";
        if (!string.IsNullOrWhiteSpace(username) && password.Contains(username.Trim(), StringComparison.OrdinalIgnoreCase))
            return "كلمة المرور يجب ألا تحتوي على اسم الدخول.";
        return null;
    }

    public static string Temporary()
    {
        static char Pick(string set) => set[RandomNumberGenerator.GetInt32(set.Length)];
        var all = Letters + Digits + Symbols;
        var chars = new List<char> { Pick(Letters), Pick(Letters), Pick(Digits), Pick(Digits), Pick(Symbols) };
        while (chars.Count < 14)
            chars.Add(Pick(all));
        for (var i = chars.Count - 1; i > 0; i--)
        {
            var j = RandomNumberGenerator.GetInt32(i + 1);
            (chars[i], chars[j]) = (chars[j], chars[i]);
        }
        return new string(chars.ToArray());
    }
}

public sealed class FrontendRuntime(IWebHostEnvironment environment, IConfiguration configuration)
{
    public bool DemoMode => environment.IsDevelopment() && configuration.GetValue<bool>("Frontend:DemoMode");
}

public static class AccountRules
{
    /// <summary>Admin departments that work across the system (migration 070); every other department is tied to one school.</summary>
    public static readonly string[] SystemDepartments = ["all", "it", "platform"];
    public const string Scheme = "AspNetCore.Identity.V3";
    public static string Normalize(string username) => username.Trim().Normalize(NormalizationForm.FormKC).ToUpperInvariant();
    public static string Stamp(string hash) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(hash)));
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
        "admin" or "principal" or "supervisor" or "teacher" or "student" or "parent" => sqlRole,
        _ => null
    };
}
