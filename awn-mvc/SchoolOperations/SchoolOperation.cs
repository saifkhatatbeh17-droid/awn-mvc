using System.Data;
using System.Text.Json;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using Microsoft.Data.SqlClient;
namespace awn_mvc.SchoolOperations;

public sealed class OperationProblem(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}
public static class SchoolOperation
{
    /// <summary>A stored UTC timestamp as the school's wall-clock time, for printed documents.</summary>
    public static DateTime SchoolLocal(DateTime utc, string zone) =>
        TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), TimeZoneInfo.FindSystemTimeZoneById(zone));
    public static SqlCommand Command(SqlConnection c, SqlTransaction? t, string sql, params (string, SqlDbType, object?)[] parameters)
    {
        var cmd = new SqlCommand(sql, c, t);
        foreach (var (k, type, v) in parameters)
            cmd.Parameters.Add(k, type).Value = v ?? DBNull.Value;
        return cmd;
    }
    public static Dictionary<string, object?> Row(SqlDataReader r)
    {
        var row = new Dictionary<string, object?>();
        for (var i = 0; i < r.FieldCount; i++)
            row[r.GetName(i)] = r.IsDBNull(i) ? null : r.GetValue(i) switch
            {
                DateTime d when r.GetDataTypeName(i) == "date" => DateOnly.FromDateTime(d),
                byte[] b => Convert.ToBase64String(b),
                TimeSpan tm => TimeOnly.FromTimeSpan(tm).ToString("HH:mm:ss"),
                var v => v
            };
        return row;
    }
    public static void Paging(int offset, int limit)
    {
        if (offset < 0 || limit is < 1 or > 200)
            throw new OperationProblem(400, "حدود عرض السجلات غير صالحة.");
    }
    public static void Text(string? value, int max, string label)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Length > max)
            throw new OperationProblem(400, "تحقق من " + label + ".");
    }
    public static void Revision(string? actual, string? expected)
    {
        if (string.IsNullOrEmpty(expected) || actual != expected)
            throw new OperationProblem(409, "تغير السجل منذ فتحه. احتفظ بقيمك وحدّث البيانات قبل المحاولة.");
    }
    public static Guid School(AccountSession a, Guid? requested)
    {
        if (a.Role != "admin" && requested is not null && requested != a.SchoolId)
            throw new OperationProblem(404, "المدرسة غير متاحة.");
        return (a.Role == "admin" ? requested ?? a.SchoolId : a.SchoolId) ?? throw new OperationProblem(400, "اختر مدرسة متاحة.");
    }
    public static Guid OperationalSchool(AccountSession a, Guid? requested)
    {
        if (a.Role != "admin" && requested is not null && requested != a.SchoolId)
            throw new OperationProblem(403, "لا تملك صلاحية الوصول إلى هذه المدرسة.");
        return (a.Role == "admin" ? requested ?? a.SchoolId : a.SchoolId) ?? throw new OperationProblem(400, "اختر مدرسة متاحة.");
    }
    public static async Task<(Guid Org, DateOnly Today)> Scope(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, string? permission, CancellationToken ct)
    {
        if (permission is not null && !await SqlPermissionGate.AllowsAsync(c, t, a, permission, ct))
            throw new OperationProblem(403, "لا تملك صلاحية هذا الإجراء.");
        var global = a.Role == "admin" && a.OrganizationId is null && a.SchoolId is null;
        await using var cmd = Command(c, t, "SELECT s.OrganizationId,s.TimeZoneId FROM core.School s JOIN core.Organization o ON o.OrganizationId=s.OrganizationId WHERE s.SchoolId=@s AND s.Status='active' AND o.Status='active' AND(@global=1 OR(s.OrganizationId=@org AND(@own IS NULL OR s.SchoolId=@own)));", ("@s", SqlDbType.UniqueIdentifier, school), ("@global", SqlDbType.Bit, global), ("@org", SqlDbType.UniqueIdentifier, a.OrganizationId), ("@own", SqlDbType.UniqueIdentifier, a.SchoolId));
        Guid org;
        DateOnly today;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (!await r.ReadAsync(ct))
                throw new OperationProblem(404, "المدرسة غير متاحة.");
            org = r.GetGuid(0);
            try
            {
                today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById(r.GetString(1))));
            }
            catch (TimeZoneNotFoundException) { throw new OperationProblem(503, "تحقق من المنطقة الزمنية للمدرسة."); }
            catch (InvalidTimeZoneException) { throw new OperationProblem(503, "إعداد المنطقة الزمنية غير صالح."); }
        }
        if (a.SchoolId is not null)
        {
            await using var member = Command(c, t, "SELECT COUNT(*) FROM security.SchoolMembership WHERE UserId=@u AND SchoolId=@s AND MemberType=@role AND Status='active' AND ValidFrom<=@today AND(ValidTo IS NULL OR ValidTo>=@today);", ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@s", SqlDbType.UniqueIdentifier, school), ("@role", SqlDbType.VarChar, a.Role), ("@today", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue)));
            if (Convert.ToInt32(await member.ExecuteScalarAsync(ct)) == 0)
                throw new OperationProblem(403, "لا توجد عضوية مدرسية فعالة لهذا الدور.");
        }
        await using var license = Command(c, t, "EXEC core.AssertOrganizationLicense @OrganizationId=@org;", ("@org", SqlDbType.UniqueIdentifier, org));
        await license.ExecuteNonQueryAsync(ct);
        return (org, today);
    }
    public static async Task<Guid> Employee(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, CancellationToken ct)
    {
        await using var cmd = Command(c, t, "SELECT e.EmployeeId FROM people.EmployeeProfile e JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE u.UserId=@u AND e.SchoolId=@s AND e.EmploymentStatus IN('active','on_leave');", ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@s", SqlDbType.UniqueIdentifier, school));
        return await cmd.ExecuteScalarAsync(ct) is Guid id ? id : throw new OperationProblem(409, "يلزم ربط حسابك بملف موظف فعال أولًا.");
    }
    public static async Task Audit(SqlConnection c, SqlTransaction t, AccountSession a, Guid school, Guid org, string action, string entity, Guid id, object detail, CancellationToken ct)
    {
        await using var cmd = Command(c, t, "INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@o,@s,@u,@action,@entity,@id,'success',@json);", ("@o", SqlDbType.UniqueIdentifier, org), ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@action", SqlDbType.VarChar, action), ("@entity", SqlDbType.VarChar, entity), ("@id", SqlDbType.NVarChar, id.ToString()), ("@json", SqlDbType.NVarChar, JsonSerializer.Serialize(detail)));
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
