using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Leaves;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record LeaveRenewalInput(DateOnly PeriodStart, DateOnly PeriodEnd, string? Revision);

/// <summary>
/// Prepares next year's balances: each person's latest yearly balance of each type is repeated for the year that
/// follows it, with the same number of days. Days left over are not carried, and no existing balance is changed.
/// </summary>
public sealed partial class LeaveService
{
    private sealed record RenewalRow(Guid EmployeeId, string EmployeeName, string LeaveType, decimal EntitledDays, Guid SourceId);
    private sealed record RenewalGroup(DateOnly PeriodStart, DateOnly PeriodEnd, string Revision, List<RenewalRow> Records);
    private sealed record RenewalSkip(string EmployeeName, string? LeaveType, string Reason);

    public async Task<object> RenewalAsync(AccountSession a, Guid? requested, CancellationToken ct)
    {
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "leave.balances.manage", ct);
        var (groups, skipped, ready) = await RenewalPlan(c, null, school, scope.Today, ct);
        return new { today = scope.Today, groups, skipped, ready };
    }

    public async Task<object> RenewAsync(AccountSession a, Guid? requested, LeaveRenewalInput x, CancellationToken ct)
    {
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "leave.balances.manage", ct);
        var (groups, _, _) = await RenewalPlan(c, t, school, scope.Today, ct);
        // What is saved must be what the summary showed.
        var group = groups.Find(g => g.PeriodStart == x.PeriodStart && g.PeriodEnd == x.PeriodEnd);
        if (group is null || group.Revision != x.Revision)
            throw new OperationProblem(409, "تغيرت الأرصدة منذ عرض الملخص. أغلقه وافتحه من جديد لمراجعة أحدث الأرقام.");
        foreach (var row in group.Records)
        {
            var id = Guid.NewGuid();
            await using (var cmd = Command(c, t, "INSERT attendance.LeaveEntitlement(LeaveEntitlementId,SchoolId,EmployeeId,LeaveTypeCode,PeriodStart,PeriodEnd,EntitledDays) VALUES(@id,@s,@e,@type,@from,@to,@days);", ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@e", SqlDbType.UniqueIdentifier, row.EmployeeId), ("@type", SqlDbType.VarChar, row.LeaveType), ("@from", SqlDbType.Date, x.PeriodStart.ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, x.PeriodEnd.ToDateTime(TimeOnly.MinValue)), ("@days", SqlDbType.Decimal, row.EntitledDays)))
                await cmd.ExecuteNonQueryAsync(ct);
            await Audit(c, t, a, school, scope.Org, "leave.balance.renew", "attendance.LeaveEntitlement", id, new
            {
                Note = "تجهيز أرصدة السنة الجديدة",
                row.EmployeeId,
                row.LeaveType,
                x.PeriodStart,
                x.PeriodEnd,
                row.EntitledDays,
                row.SourceId
            }, ct);
        }
        await t.CommitAsync(ct);
        return new { count = group.Records.Count };
    }

    private static async Task<(List<RenewalGroup> Groups, List<RenewalSkip> Skipped, int Ready)> RenewalPlan(SqlConnection c, SqlTransaction? t, Guid school, DateOnly today, CancellationToken ct)
    {
        var rows = new Dictionary<(DateOnly From, DateOnly To), List<RenewalRow>>();
        var skipped = new List<RenewalSkip>();
        var ready = 0;
        var locks = t is null ? "" : " WITH(UPDLOCK,HOLDLOCK)";
        await using (var cmd = Command(c, t, "WITH latest AS(SELECT LeaveEntitlementId,EmployeeId,LeaveTypeCode,PeriodStart,PeriodEnd,EntitledDays,ROW_NUMBER() OVER(PARTITION BY EmployeeId,LeaveTypeCode ORDER BY PeriodEnd DESC,LeaveEntitlementId) AS n FROM attendance.LeaveEntitlement" + locks + " WHERE SchoolId=@s) SELECT em.EmployeeId,CONCAT(p.GivenName,N' ',p.FamilyName),l.LeaveTypeCode,l.PeriodStart,l.PeriodEnd,l.EntitledDays,l.LeaveEntitlementId FROM people.EmployeeProfile em JOIN people.Person p ON p.PersonId=em.PersonId LEFT JOIN latest l ON l.EmployeeId=em.EmployeeId AND l.n=1 WHERE em.SchoolId=@s AND em.EmploymentStatus IN('active','on_leave') ORDER BY p.GivenName,p.FamilyName,em.EmployeeId,l.LeaveTypeCode;", ("@s", SqlDbType.UniqueIdentifier, school)))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
            {
                var name = r.GetString(1);
                if (r.IsDBNull(2))
                {
                    skipped.Add(new(name, null, "none"));
                    continue;
                }
                var type = r.GetString(2);
                DateOnly from = DateOnly.FromDateTime(r.GetDateTime(3)), to = DateOnly.FromDateTime(r.GetDateTime(4));
                if (from > today)
                {
                    ready++;
                    continue;
                }
                var nextFrom = to.AddDays(1);
                var nextTo = nextFrom.AddYears(1).AddDays(-1);
                // Only a full year says how long the next period is, and a year long gone says nothing about this one.
                if (to != from.AddYears(1).AddDays(-1))
                    skipped.Add(new(name, type, "period"));
                else if (nextTo < today)
                    skipped.Add(new(name, type, "old"));
                else
                {
                    if (!rows.TryGetValue((nextFrom, nextTo), out var list))
                        rows[(nextFrom, nextTo)] = list = [];
                    list.Add(new(r.GetGuid(0), name, type, r.GetDecimal(5), r.GetGuid(6)));
                }
            }
        var groups = rows.OrderBy(g => g.Key.From).ThenBy(g => g.Key.To)
            .Select(g => new RenewalGroup(g.Key.From, g.Key.To, Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(g.Value)))), g.Value)).ToList();
        return (groups, skipped, ready);
    }
}
