using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Leaves;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record LeaveBalanceInput(Guid EmployeeId, [Required] string LeaveType, DateOnly PeriodStart, DateOnly PeriodEnd, decimal EntitledDays, string? Revision, [Required, StringLength(500)] string Note);
public sealed partial class LeaveService
{
    private static string BalanceRevision(Dictionary<string, object?> row) => Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(row))));
    public async Task<object> BalancesAsync(AccountSession a, Guid? requested, int offset, int limit, CancellationToken ct, bool ownOnly = false, bool? current = null)
    {
        Paging(offset, limit);
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var manage = !ownOnly && await awn_mvc.AccountManagement.SqlPermissionGate.AllowsAsync(c, null, a, "leave.decide", ct);
        var scope=await Scope(c, null, a, school, manage ? "leave.decide" : "leave.request", ct);
        Guid? employee = manage ? null : await Employee(c, null, a, school, ct);
        var sql = "FROM attendance.LeaveEntitlement e JOIN people.EmployeeProfile em ON em.EmployeeId=e.EmployeeId JOIN people.Person p ON p.PersonId=em.PersonId OUTER APPLY(SELECT COALESCE(SUM(u.DaysUsed),0) used FROM attendance.LeaveUsage u WHERE u.LeaveEntitlementId=e.LeaveEntitlementId) u WHERE e.SchoolId=@s AND(@employee IS NULL OR e.EmployeeId=@employee) AND(@current IS NULL OR (@current=1 AND e.PeriodEnd>=@today) OR (@current=0 AND e.PeriodEnd<@today))";
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@employee", SqlDbType.UniqueIdentifier, employee), ("@current", SqlDbType.Bit, current), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Command(c, null, "SELECT COUNT(*) " + sql, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        var records = new List<object>();
        await using (var cmd = Command(c, null, "SELECT e.LeaveEntitlementId AS id,e.EmployeeId AS employeeId,CONCAT(p.GivenName,N' ',p.FamilyName) AS employeeName,e.LeaveTypeCode AS leaveType,e.PeriodStart AS periodStart,e.PeriodEnd AS periodEnd,e.EntitledDays AS entitledDays,u.used AS usedDays,e.EntitledDays-u.used AS remainingDays " + sql + " ORDER BY e.PeriodStart DESC,p.GivenName,p.FamilyName,e.EmployeeId,e.LeaveTypeCode,e.LeaveEntitlementId OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
            {
                var row = Row(r);
                row["revision"] = BalanceRevision(row);
                records.Add(row);
            }
        return new
        {
            records,
            today=scope.Today,
            total,
            offset,
            limit,
            canManage = !ownOnly && await SqlPermissionGate.AllowsAsync(c, null, a, "leave.balances.manage", ct),
            policy = "يُحدد الرصيد من الإدارة، ويُحدد عدد الأيام المحتسبة عند الاعتماد؛ لا تفترض المنظومة سياسة قانونية أو أيام عطلة."
        };
    }
    public async Task<object> SaveBalanceAsync(AccountSession a, Guid? requested, Guid? id, LeaveBalanceInput x, CancellationToken ct)
    {
        Text(x.Note, 500, "سبب تعديل الرصيد");
        if (x.LeaveType is not ("annual" or "sick" or "personal" or "unpaid") || x.PeriodEnd < x.PeriodStart || x.EntitledDays is < 0 or > 99999 || decimal.Round(x.EntitledDays, 2) != x.EntitledDays)
            throw new OperationProblem(400, "بيانات رصيد الإجازات غير صالحة.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "leave.balances.manage", ct);
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM people.EmployeeProfile WHERE SchoolId=@s AND EmployeeId=@e AND EmploymentStatus IN('active','on_leave');", ("@s", SqlDbType.UniqueIdentifier, school), ("@e", SqlDbType.UniqueIdentifier, x.EmployeeId)))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) != 1)
                throw new OperationProblem(400, "الموظف غير متاح.");
        var target = id ?? Guid.NewGuid();
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@e", SqlDbType.UniqueIdentifier, x.EmployeeId), ("@type", SqlDbType.VarChar, x.LeaveType), ("@from", SqlDbType.Date, x.PeriodStart.ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, x.PeriodEnd.ToDateTime(TimeOnly.MinValue)), ("@id", SqlDbType.UniqueIdentifier, target), ("@days", SqlDbType.Decimal, x.EntitledDays) };
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM attendance.LeaveEntitlement WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND EmployeeId=@e AND LeaveTypeCode=@type AND LeaveEntitlementId<>@id AND PeriodStart<=@to AND PeriodEnd>=@from;", ps))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0)
                throw new OperationProblem(409, "توجد فترة رصيد متداخلة للموظف ونوع الإجازة.");
        if (id is not null)
        {
            Dictionary<string, object?> old;
            await using (var cmd = Command(c, t, "SELECT e.LeaveEntitlementId AS id,e.EmployeeId AS employeeId,CONCAT(p.GivenName,N' ',p.FamilyName) AS employeeName,e.LeaveTypeCode AS leaveType,e.PeriodStart AS periodStart,e.PeriodEnd AS periodEnd,e.EntitledDays AS entitledDays,COALESCE(u.used,0) AS usedDays,e.EntitledDays-COALESCE(u.used,0) AS remainingDays FROM attendance.LeaveEntitlement e WITH(UPDLOCK,HOLDLOCK) JOIN people.EmployeeProfile em ON em.EmployeeId=e.EmployeeId JOIN people.Person p ON p.PersonId=em.PersonId OUTER APPLY(SELECT SUM(DaysUsed) used FROM attendance.LeaveUsage WHERE LeaveEntitlementId=e.LeaveEntitlementId) u WHERE e.SchoolId=@s AND e.LeaveEntitlementId=@id;", ps))
            await using (var r = await cmd.ExecuteReaderAsync(ct))
            {
                if (!await r.ReadAsync(ct))
                    throw new OperationProblem(404, "الرصيد غير متاح.");
                old = Row(r);
            }
            Revision(BalanceRevision(old), x.Revision);
            if ((Guid)old["employeeId"]! != x.EmployeeId || (string)old["leaveType"]! != x.LeaveType || (DateOnly)old["periodStart"]! != x.PeriodStart || (DateOnly)old["periodEnd"]! != x.PeriodEnd)
                throw new OperationProblem(400, "يمكن تعديل عدد الأيام فقط؛ هوية فترة الرصيد ثابتة.");
            if (Convert.ToDecimal(old["usedDays"]) > x.EntitledDays)
                throw new OperationProblem(409, "لا يمكن تخفيض الرصيد عن المستهلك المعتمد.");
        }
        await using (var cmd = Command(c, t, id is null ? "INSERT attendance.LeaveEntitlement(LeaveEntitlementId,SchoolId,EmployeeId,LeaveTypeCode,PeriodStart,PeriodEnd,EntitledDays) VALUES(@id,@s,@e,@type,@from,@to,@days);" : "UPDATE attendance.LeaveEntitlement SET EntitledDays=@days WHERE LeaveEntitlementId=@id;", ps))
            await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, id is null ? "leave.balance.create" : "leave.balance.update", "attendance.LeaveEntitlement", target, new
        {
            x.Note,
            x.EmployeeId,
            x.LeaveType,
            x.PeriodStart,
            x.PeriodEnd,
            x.EntitledDays
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id = target
        };
    }
    private static async Task ApplyUsage(SqlConnection c, SqlTransaction t, Guid school, Guid leave, Dictionary<string, object?> old, decimal? days, CancellationToken ct)
    {
        if (days is not null && (days <= 0 || decimal.Round(days.Value, 2) != days))
            throw new OperationProblem(400, "عدد أيام الاستهلاك غير صالح.");
        if ((string)old["leaveType"]! == "departure")
        {
            if (days is not null)
                throw new OperationProblem(400, "المغادرة الزمنية لا تخصم أيامًا من رصيد الإجازة.");
            return;
        }
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@e", SqlDbType.UniqueIdentifier, old["employeeId"]), ("@type", SqlDbType.VarChar, old["leaveType"]), ("@from", SqlDbType.Date, ((DateOnly)old["startDate"]!).ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, ((DateOnly)old["endDate"]!).ToDateTime(TimeOnly.MinValue)) };
        var balances = new List<(Guid Id, DateOnly Start, DateOnly End, decimal Available)>();
        await using (var cmd = Command(c, t, "SELECT e.LeaveEntitlementId,e.PeriodStart,e.PeriodEnd,e.EntitledDays-COALESCE(u.used,0) FROM attendance.LeaveEntitlement e WITH(UPDLOCK,HOLDLOCK) OUTER APPLY(SELECT SUM(DaysUsed) used FROM attendance.LeaveUsage WITH(UPDLOCK,HOLDLOCK) WHERE LeaveEntitlementId=e.LeaveEntitlementId) u WHERE e.SchoolId=@s AND e.EmployeeId=@e AND e.LeaveTypeCode=@type AND e.PeriodStart<=@to AND e.PeriodEnd>=@from;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                balances.Add((r.GetGuid(0), DateOnly.FromDateTime(r.GetDateTime(1)), DateOnly.FromDateTime(r.GetDateTime(2)), r.GetDecimal(3)));
        if (balances.Count == 0)
        {
            if (days is not null)
                throw new OperationProblem(409, "لم يُضبط رصيد لهذا النوع والفترة؛ اضبطه من الإدارة أولًا أو اعتمد دون احتساب رصيد.");
            return;
        }
        if (balances.Count != 1 || balances[0].Start > (DateOnly)old["startDate"]! || balances[0].End < (DateOnly)old["endDate"]!)
            throw new OperationProblem(409, "الطلب يمتد عبر فترات رصيد مختلفة؛ قسّمه حسب الفترات.");
        if (days is null)
            throw new OperationProblem(400, "يوجد رصيد مضبوط؛ أدخل عدد الأيام المحتسبة وفق سياسة المدرسة.");
        if (days > balances[0].Available || days > ((DateOnly)old["endDate"]!).DayNumber - ((DateOnly)old["startDate"]!).DayNumber + 1)
            throw new OperationProblem(409, "الأيام المحتسبة تتجاوز الرصيد المتبقي أو مدة الطلب.");
        await using var save = Command(c, t, "INSERT attendance.LeaveUsage(SchoolId,LeaveEntitlementId,LeaveRequestId,DaysUsed) VALUES(@s,@balance,@leave,@days);", ("@s", SqlDbType.UniqueIdentifier, school), ("@balance", SqlDbType.UniqueIdentifier, balances[0].Id), ("@leave", SqlDbType.UniqueIdentifier, leave), ("@days", SqlDbType.Decimal, days));
        await save.ExecuteNonQueryAsync(ct);
    }
}
