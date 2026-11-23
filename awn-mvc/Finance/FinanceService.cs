using System.Data;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Data.SqlClient;
using System.Text;
using static awn_mvc.SchoolOperations.SchoolOperation;
using awn_mvc.SchoolOperations;

namespace awn_mvc.Finance;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record FeeItemInput(Guid RequestId, string Code, string Name, string? Description);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record FeeAccountInput(Guid RequestId, Guid StudentId, Guid YearId, string Currency);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PlanLine(DateOnly DueDate, decimal Amount);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ChargeInput(Guid RequestId, Guid FeeItemId, decimal Amount, string? Description, List<PlanLine> Installments);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ScheduleInput(Guid RequestId, string Revision, List<PlanLine> Installments);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PaymentInput(Guid RequestId, decimal Amount, string Method, string? Reference);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ApprovalInput(Guid RequestId, string Type, Guid? PaymentId, decimal Amount, string Reason);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record DecisionInput(Guid RequestId, string Revision, string Decision, string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SiblingPolicyInput(bool IsEnabled, decimal DiscountPercent, int StartsFromChild, string SiblingOrder, List<Guid> FeeItemIds, string? Revision);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SiblingRequestInput(Guid YearId, List<Guid> ChargeIds);

public sealed class FinanceService(SqlAccountStore accounts, IDataProtectionProvider protection)
{
    private readonly IDataProtector receiptTokens = protection.CreateProtector("Awn.Receipt.058");
    private const string ApprovalPermission = "finance.approve";
    private const string OwnRequest = """
        (r.RequestedByUserId=@u OR EXISTS(
            SELECT 1 FROM security.UserAccount maker JOIN security.UserAccount reviewer ON reviewer.PersonId=maker.PersonId
            WHERE maker.UserId=r.RequestedByUserId AND reviewer.UserId=@u))
        """;
    private const string ChargeQuery = """
SELECT x.ChargeId AS id,x.StudentFeeAccountId AS accountId,x.FeeItemId AS feeItemId,f.Name AS feeName,x.Description AS description,x.Amount AS gross,x.CurrencyCode AS currency,x.DueDate AS dueDate,x.Status AS storedStatus,x.RowVersion AS revision,
COALESCE(adj.total,0) AS adjustment,CASE WHEN x.Status IN('cancelled','reversed') THEN 0 ELSE x.Amount+COALESCE(adj.total,0) END AS net,
COALESCE(pay.total,0) AS paid,CASE WHEN x.Status IN('cancelled','reversed') THEN 0 ELSE x.Amount+COALESCE(adj.total,0)-COALESCE(pay.total,0) END AS balance
FROM finance.Charge x JOIN finance.FeeItem f ON f.SchoolId=x.SchoolId AND f.FeeItemId=x.FeeItemId
OUTER APPLY(SELECT SUM(CASE WHEN a.AdjustmentType='debit_correction' THEN a.Amount ELSE -a.Amount END) total FROM finance.ChargeAdjustment a WHERE a.SchoolId=x.SchoolId AND a.ChargeId=x.ChargeId) adj
OUTER APPLY(SELECT SUM(p.Amount-COALESCE(rv.total,0)) total FROM finance.Installment i JOIN finance.PaymentAttempt pa ON pa.SchoolId=i.SchoolId AND pa.InstallmentId=i.InstallmentId JOIN finance.Payment p ON p.SchoolId=pa.SchoolId AND p.PaymentAttemptId=pa.PaymentAttemptId OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) rv WHERE i.SchoolId=x.SchoolId AND i.ChargeId=x.ChargeId) pay
""";
    private const string InstallmentQuery = """
SELECT i.InstallmentId AS id,i.ChargeId AS chargeId,i.SequenceNo AS sequence,i.DueDate AS dueDate,i.Amount AS amount,i.Status AS storedStatus,COALESCE(pay.total,0) AS paid,CASE WHEN i.Status='cancelled' THEN 0 ELSE i.Amount-COALESCE(pay.total,0) END AS balance
FROM finance.Installment i OUTER APPLY(SELECT SUM(p.Amount-COALESCE(rv.total,0)) total FROM finance.PaymentAttempt pa JOIN finance.Payment p ON p.SchoolId=pa.SchoolId AND p.PaymentAttemptId=pa.PaymentAttemptId OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) rv WHERE pa.SchoolId=i.SchoolId AND pa.InstallmentId=i.InstallmentId) pay
""";
    private static async Task<List<Dictionary<string, object?>>> Rows(SqlConnection c, SqlTransaction? t, string sql, CancellationToken ct, params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        var rows = new List<Dictionary<string, object?>>();
        while (await rd.ReadAsync(ct))
            rows.Add(Row(rd));
        return rows;
    }
    private static decimal Money(Dictionary<string, object?> row, string key) => Convert.ToDecimal(row[key]);
    private static async Task<bool> CanApprove(SqlConnection c, SqlTransaction? t, AccountSession actor, CancellationToken ct) =>
        actor.SqlRole == "admin" && await SqlPermissionGate.AllowsAsync(c, t, actor, ApprovalPermission, ct);
    private static void RequireReader(AccountSession actor)
    {
        if (actor.SqlRole is not ("admin" or "parent"))
            throw new OperationProblem(403, "الحسابات المالية متاحة لمسؤول النظام وولي الأمر المصرح له فقط.");
    }
    private static void Currency(string code)
    {
        if (code is not ("JOD" or "USD" or "EUR"))
            throw new OperationProblem(400, "العملات المدعومة حاليًا JOD وUSD وEUR.");
    }
    private static void Amount(decimal value, string currency)
    {
        if (value <= 0 || value > 1_000_000_000m || decimal.Round(value, currency == "JOD" ? 3 : 2) != value)
            throw new OperationProblem(400, "تحقق من المبلغ وعدد المنازل العشرية للعملة.");
    }
    private static void OptionalText(string? value, int max)
    {
        if (value?.Length > max)
            throw new OperationProblem(400, "النص أطول من الحد المسموح.");
    }
    private static void Plan(List<PlanLine>? lines, decimal total, string currency)
    {
        if (lines is null || lines.Count is < 1 or > 120 || lines.Any(x => x is null))
            throw new OperationProblem(400, "يجب أن يساوي مجموع الأقساط صافي الرسم، وبحد أقصى 120 قسطًا.");
        foreach (var line in lines)
            Amount(line.Amount, currency);
        if (lines.Sum(x => x.Amount) != total)
            throw new OperationProblem(400, "مجموع الأقساط لا يساوي صافي الرسم.");
        DateOnly? last = null;
        foreach (var l in lines)
        {
            if (l.DueDate.Year < 2000 || l.DueDate.Year > 2200 || last > l.DueDate)
                throw new OperationProblem(400, "رتب مواعيد الأقساط تصاعديًا وتحقق من التواريخ.");
            last = l.DueDate;
        }
    }
    private static async Task<Dictionary<string, object?>> Account(SqlConnection c, SqlTransaction? t, AccountSession actor, Guid school, Guid id, DateOnly today, CancellationToken ct, bool write = false)
    {
        var rows = await Rows(c, t, """
SELECT a.StudentFeeAccountId AS id,a.StudentId AS studentId,a.SchoolYearId AS yearId,a.CurrencyCode AS currency,a.Status AS status,a.RowVersion AS revision,s.StudentNumber AS studentNumber,CONCAT(p.GivenName,N' ',p.FamilyName) AS studentName,y.Name AS yearName,sc.Name AS schoolName
FROM finance.StudentFeeAccount a JOIN people.StudentProfile s ON s.SchoolId=a.SchoolId AND s.StudentId=a.StudentId JOIN people.Person p ON p.PersonId=s.PersonId JOIN core.SchoolYear y ON y.SchoolId=a.SchoolId AND y.SchoolYearId=a.SchoolYearId JOIN core.School sc ON sc.SchoolId=a.SchoolId
WHERE a.SchoolId=@s AND a.StudentFeeAccountId=@id AND(@parent=0 OR EXISTS(SELECT 1 FROM people.StudentGuardian sg JOIN people.GuardianProfile g ON g.GuardianId=sg.GuardianId JOIN security.UserAccount u ON u.PersonId=g.PersonId WHERE sg.SchoolId=a.SchoolId AND sg.StudentId=a.StudentId AND u.UserId=@u AND sg.Status='active' AND sg.CanViewFinance=1 AND sg.ValidFrom<=@today AND(sg.ValidTo IS NULL OR sg.ValidTo>=@today)))
""", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@parent", SqlDbType.Bit, actor.Role == "parent"), ("@u", SqlDbType.UniqueIdentifier, actor.Id), ("@today", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue)));
        if (rows.Count == 0)
            throw new OperationProblem(404, "الحساب المالي غير متاح.");
        if (write && (string)rows[0]["status"]! != "active")
            throw new OperationProblem(409, "الحساب المالي غير فعال؛ لا يمكن تسجيل حركة جديدة.");
        return rows[0];
    }
    private async Task<Guid> Write<T>(AccountSession a, Guid school, string permission, string operation, Guid request, T payload, Func<SqlConnection, SqlTransaction, Guid, DateOnly, Task<Guid>> action, CancellationToken ct)
    {
        if (a.SqlRole != "admin")
            throw new OperationProblem(403, "إدارة الحسابات والاعتمادات المالية لمسؤول النظام فقط.");
        if (request == Guid.Empty)
            throw new OperationProblem(400, "مرجع العملية مطلوب لمنع التكرار.");
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, permission, ct);
        await using (var gate = Command(c, t, "DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=@key,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;IF @r<0 THROW 52106,'Finance operation busy; retry with same request id.',1;", ("@key", SqlDbType.NVarChar, "Awn.Finance:" + school)))
            await gate.ExecuteNonQueryAsync(ct);
        var hash = SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(payload));
        var prior = await Rows(c, t, "SELECT ActorUserId AS actor,Operation AS operation,PayloadHash AS hash,ResultId AS id FROM finance.CommandResult WHERE SchoolId=@s AND RequestId=@r;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@r", SqlDbType.UniqueIdentifier, request));
        if (prior.Count > 0)
        {
            var old = prior[0];
            if ((Guid)old["actor"]! != a.Id || (string)old["operation"]! != operation || (string)old["hash"]! != Convert.ToBase64String(hash))
                throw new OperationProblem(409, "مرجع العملية مستخدم بقيم أخرى. لا تغير مرجع دفعة غير مؤكدة؛ حدّث الكشف أولًا.");
            await t.CommitAsync(ct);
            return (Guid)old["id"]!;
        }
        var id = await action(c, t, scope.Org, scope.Today);
        await using (var save = Command(c, t, "INSERT finance.CommandResult(SchoolId,RequestId,ActorUserId,Operation,PayloadHash,ResultId)VALUES(@s,@r,@u,@op,@h,@id);", ("@s", SqlDbType.UniqueIdentifier, school), ("@r", SqlDbType.UniqueIdentifier, request), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@op", SqlDbType.VarChar, operation), ("@h", SqlDbType.Binary, hash), ("@id", SqlDbType.UniqueIdentifier, id)))
            await save.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, operation, "finance.Command", id, new
        {
            requestId = request,
            request = payload
        }, ct);
        await t.CommitAsync(ct);
        return id;
    }
    public async Task<object> Catalog(AccountSession a, Guid school, string? search, int offset, int limit, CancellationToken ct)
    {
        RequireReader(a);
        School(a, school);
        Paging(offset, limit);
        OptionalText(search, 100);
        if (a.Role == "parent")
            throw new OperationProblem(403, "قائمة الطلاب المالية لموظفي المالية والإدارة المخولين فقط.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, school, "finance.read", ct);
        var students = await Rows(c, null, "SELECT s.StudentId AS id,s.StudentNumber AS code,CONCAT(p.GivenName,N' ',p.FamilyName) AS name,COUNT(*) OVER() AS total," +
            // The years a student already has an account for, so the picker does not offer a duplicate silently.
            "(SELECT STRING_AGG(CONVERT(nvarchar(36),fa.SchoolYearId),N',') FROM finance.StudentFeeAccount fa WHERE fa.SchoolId=s.SchoolId AND fa.StudentId=s.StudentId) AS accountYearIds " +
            "FROM people.StudentProfile s JOIN people.Person p ON p.PersonId=s.PersonId WHERE s.SchoolId=@s AND s.Status='active' AND(@q=N'' OR CHARINDEX(@q,CONCAT(s.StudentNumber,N' ',p.GivenName,N' ',p.FamilyName))>0) ORDER BY s.StudentNumber,s.StudentId OFFSET @o ROWS FETCH NEXT @l ROWS ONLY;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@q", SqlDbType.NVarChar, search?.Trim() ?? ""), ("@o", SqlDbType.Int, offset), ("@l", SqlDbType.Int, limit));
        var years = await Rows(c, null, "SELECT SchoolYearId AS id,Name AS name,Status AS status FROM core.SchoolYear WHERE SchoolId=@s ORDER BY StartDate DESC,SchoolYearId;", ct, ("@s", SqlDbType.UniqueIdentifier, school));
        var items = await Rows(c, null, "SELECT FeeItemId AS id,Code AS code,Name AS name,Description AS description,Status AS status FROM finance.FeeItem WHERE SchoolId=@s ORDER BY Code,FeeItemId;", ct, ("@s", SqlDbType.UniqueIdentifier, school));
        return new
        {
            students,
            years,
            items,
            offset,
            limit,
            canManage = a.SqlRole == "admin" && await SqlPermissionGate.AllowsAsync(c, null, a, "finance.manage", ct),
            canApprove = await CanApprove(c, null, a, ct)
        };
    }
    // Cash without a cashier reference is stored as CASH-<request id>; that is not a reference anyone wrote.
    private static bool IsGeneratedCashReference(string? reference) =>
        reference is not null && System.Text.RegularExpressions.Regex.IsMatch(reference, "^CASH-[0-9a-f]{32}$");

    public async Task<object> ListAccounts(AccountSession a, Guid school, Guid? student, string? search, int offset, int limit, CancellationToken ct)
    {
        RequireReader(a);
        School(a, school);
        Paging(offset, limit);
        OptionalText(search, 100);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "finance.read", ct);
        var parentFilter = a.Role == "parent" ? "AND EXISTS(SELECT 1 FROM people.StudentGuardian sg JOIN people.GuardianProfile g ON g.GuardianId=sg.GuardianId JOIN security.UserAccount u ON u.PersonId=g.PersonId WHERE sg.SchoolId=a.SchoolId AND sg.StudentId=a.StudentId AND u.UserId=@u AND sg.Status='active' AND sg.CanViewFinance=1 AND sg.ValidFrom<=@today AND(sg.ValidTo IS NULL OR sg.ValidTo>=@today))" : "";
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@student", SqlDbType.UniqueIdentifier, student), ("@q", SqlDbType.NVarChar, search?.Trim() ?? ""), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@o", SqlDbType.Int, offset), ("@l", SqlDbType.Int, limit) };
        var from = " FROM finance.StudentFeeAccount a JOIN people.StudentProfile s ON s.SchoolId=a.SchoolId AND s.StudentId=a.StudentId JOIN people.Person p ON p.PersonId=s.PersonId JOIN core.SchoolYear y ON y.SchoolId=a.SchoolId AND y.SchoolYearId=a.SchoolYearId WHERE a.SchoolId=@s AND(@student IS NULL OR a.StudentId=@student) AND(@q=N'' OR CHARINDEX(@q,CONCAT(s.StudentNumber,N' ',p.GivenName,N' ',p.FamilyName))>0) " + parentFilter;
        var count = await Rows(c, null, "SELECT COUNT(*) AS total" + from, ct, ps);
        var rows = await Rows(c, null, "SELECT a.StudentFeeAccountId AS id,a.StudentId AS studentId,CONCAT(p.GivenName,N' ',p.FamilyName) AS studentName,s.StudentNumber AS studentNumber,y.Name AS yearName,a.CurrencyCode AS currency,a.Status AS status" + from + " ORDER BY y.StartDate DESC,s.StudentNumber,a.StudentFeeAccountId OFFSET @o ROWS FETCH NEXT @l ROWS ONLY;", ct, ps);
        return new
        {
            records = rows,
            total = count[0]["total"],
            offset,
            limit
        };
    }
    public async Task<object> Statement(AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        RequireReader(a);
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "finance.read", ct);
        var account = await Account(c, t, a, school, id, scope.Today, ct);
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id) };
        var charges = await Rows(c, t, ChargeQuery + " WHERE x.SchoolId=@s AND x.StudentFeeAccountId=@id ORDER BY x.CreatedAtUtc,x.ChargeId;", ct, ps);
        var installments = await Rows(c, t, InstallmentQuery + " WHERE i.SchoolId=@s AND EXISTS(SELECT 1 FROM finance.Charge x WHERE x.SchoolId=i.SchoolId AND x.ChargeId=i.ChargeId AND x.StudentFeeAccountId=@id) ORDER BY i.DueDate,i.SequenceNo,i.InstallmentId;", ct, ps);
        var payments = await Rows(c, t, "SELECT p.PaymentId AS id,pa.InstallmentId AS installmentId,p.Amount AS amount,p.CurrencyCode AS currency,p.Status AS status,p.SettledAtUtc AS settledAt,pa.ProviderCode AS method,p.ProviderReference AS reference,COALESCE(rv.total,0) AS refunded,rc.ReceiptId AS receiptId,rc.Serial AS serial,rc.VoidedAtUtc AS voidedAt FROM finance.Payment p JOIN finance.PaymentAttempt pa ON pa.SchoolId=p.SchoolId AND pa.PaymentAttemptId=p.PaymentAttemptId JOIN finance.Installment i ON i.SchoolId=pa.SchoolId AND i.InstallmentId=pa.InstallmentId JOIN finance.Charge x ON x.SchoolId=i.SchoolId AND x.ChargeId=i.ChargeId LEFT JOIN finance.Receipt rc ON rc.SchoolId=p.SchoolId AND rc.PaymentId=p.PaymentId OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) rv WHERE p.SchoolId=@s AND x.StudentFeeAccountId=@id ORDER BY p.SettledAtUtc DESC,p.PaymentId;", ct, ps);
        var adjustments = await Rows(c, t, "SELECT z.ChargeAdjustmentId AS id,z.ChargeId AS chargeId,z.AdjustmentType AS type,z.Amount AS amount,z.Reason AS reason,z.CreatedAtUtc AS createdAt FROM finance.ChargeAdjustment z JOIN finance.Charge x ON x.SchoolId=z.SchoolId AND x.ChargeId=z.ChargeId WHERE z.SchoolId=@s AND x.StudentFeeAccountId=@id ORDER BY z.CreatedAtUtc;", ct, ps);
        var refunds = await Rows(c, t, "SELECT z.PaymentReversalId AS id,z.PaymentId AS paymentId,z.Amount AS amount,z.Reason AS reason,z.ReversedAtUtc AS createdAt FROM finance.PaymentReversal z JOIN finance.Payment p ON p.SchoolId=z.SchoolId AND p.PaymentId=z.PaymentId JOIN finance.PaymentAttempt pa ON pa.SchoolId=p.SchoolId AND pa.PaymentAttemptId=p.PaymentAttemptId JOIN finance.Installment i ON i.SchoolId=pa.SchoolId AND i.InstallmentId=pa.InstallmentId JOIN finance.Charge x ON x.SchoolId=i.SchoolId AND x.ChargeId=i.ChargeId WHERE z.SchoolId=@s AND x.StudentFeeAccountId=@id ORDER BY z.ReversedAtUtc;", ct, ps);
        var gross = charges.Where(x => (string)x["storedStatus"]! is not ("cancelled" or "reversed")).Sum(x => Money(x, "gross"));
        var net = charges.Sum(x => Money(x, "net"));
        var paid = charges.Sum(x => Money(x, "paid"));
        var overdue = installments.Where(x => (string)x["storedStatus"]! != "cancelled" && (DateOnly)x["dueDate"]! < scope.Today).Sum(x => Money(x, "balance"));
        var canManage = a.SqlRole == "admin" && await SqlPermissionGate.AllowsAsync(c, t, a, "finance.manage", ct);
        var canApprove = await CanApprove(c, t, a, ct);
        await t.CommitAsync(ct);
        return new
        {
            account,
            charges,
            installments,
            payments,
            adjustments,
            refunds,
            totals = new
            {
                gross,
                net,
                discount = gross - net,
                paid,
                balance = net - paid,
                overdue
            },
            today = scope.Today,
            canManage,
            canApprove
        };
    }
    public Task<Guid> CreateItem(AccountSession a, Guid school, FeeItemInput x, CancellationToken ct) => Write(a, school, "finance.manage", "finance.item.created", x.RequestId, x, async (c, t, org, today) =>
    {
        Text(x.Code, 40, "رمز بند الرسوم");
        Text(x.Name, 160, "اسم البند");
        OptionalText(x.Description, 500);
        var id = Guid.NewGuid();
        await using var cmd = Command(c, t, "INSERT finance.FeeItem(FeeItemId,SchoolId,Code,Name,Description)VALUES(@id,@s,@code,@name,@d);", ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@code", SqlDbType.NVarChar, x.Code.Trim()), ("@name", SqlDbType.NVarChar, x.Name.Trim()), ("@d", SqlDbType.NVarChar, x.Description?.Trim()));
        await cmd.ExecuteNonQueryAsync(ct);
        return id;
    }, ct);
    public Task<Guid> CreateAccount(AccountSession a, Guid school, FeeAccountInput x, CancellationToken ct) => Write(a, school, "finance.manage", "finance.account.created", x.RequestId, x, async (c, t, org, today) =>
    {
        Currency(x.Currency);
        await using var check = Command(c, t, "SELECT COUNT(*) FROM people.StudentProfile s JOIN core.SchoolYear y ON y.SchoolId=s.SchoolId WHERE s.SchoolId=@s AND s.StudentId=@student AND s.Status='active' AND y.SchoolYearId=@year AND y.Status IN('active','planned');", ("@s", SqlDbType.UniqueIdentifier, school), ("@student", SqlDbType.UniqueIdentifier, x.StudentId), ("@year", SqlDbType.UniqueIdentifier, x.YearId));
        if (Convert.ToInt32(await check.ExecuteScalarAsync(ct)) != 1)
            throw new OperationProblem(404, "اختر طالبًا وسنة دراسية فعالين في المدرسة.");
        var id = Guid.NewGuid();
        await using var cmd = Command(c, t, "INSERT finance.StudentFeeAccount(StudentFeeAccountId,SchoolId,StudentId,SchoolYearId,CurrencyCode)VALUES(@id,@s,@student,@year,@currency);", ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@student", SqlDbType.UniqueIdentifier, x.StudentId), ("@year", SqlDbType.UniqueIdentifier, x.YearId), ("@currency", SqlDbType.Char, x.Currency));
        await cmd.ExecuteNonQueryAsync(ct);
        return id;
    }, ct);
    private static async Task<Dictionary<string, object?>> Charge(SqlConnection c, SqlTransaction t, Guid school, Guid id, CancellationToken ct)
    {
        var rows = await Rows(c, t, ChargeQuery + " WHERE x.SchoolId=@s AND x.ChargeId=@id;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        if (rows.Count == 0)
            throw new OperationProblem(404, "الرسم غير متاح.");
        return rows[0];
    }
    private static async Task InsertPlan(SqlConnection c, SqlTransaction t, Guid school, Guid charge, List<PlanLine> lines, CancellationToken ct)
    {
        var n = 0;
        foreach (var l in lines)
        {
            await using var cmd = Command(c, t, "INSERT finance.Installment(SchoolId,ChargeId,SequenceNo,DueDate,Amount)VALUES(@s,@c,@n,@d,@a);", ("@s", SqlDbType.UniqueIdentifier, school), ("@c", SqlDbType.UniqueIdentifier, charge), ("@n", SqlDbType.SmallInt, ++n), ("@d", SqlDbType.Date, l.DueDate.ToDateTime(TimeOnly.MinValue)), ("@a", SqlDbType.Decimal, l.Amount));
            await cmd.ExecuteNonQueryAsync(ct);
        }
    }
    public Task<Guid> CreateCharge(AccountSession a, Guid school, Guid accountId, ChargeInput x, CancellationToken ct) => Write(a, school, "finance.manage", "finance.charge.created", x.RequestId, new
    {
        accountId,
        input = x
    }, async (c, t, org, today) =>
    {
        var account = await Account(c, t, a, school, accountId, today, ct, true);
        var currency = (string)account["currency"]!;
        Amount(x.Amount, currency);
        Plan(x.Installments, x.Amount, currency);
        OptionalText(x.Description, 500);
        await using var fee = Command(c, t, "SELECT COUNT(*) FROM finance.FeeItem WHERE SchoolId=@s AND FeeItemId=@id AND Status='active';", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, x.FeeItemId));
        if (Convert.ToInt32(await fee.ExecuteScalarAsync(ct)) != 1)
            throw new OperationProblem(404, "بند الرسوم غير فعال أو غير متاح.");
        var id = Guid.NewGuid();
        await using (var cmd = Command(c, t, "INSERT finance.Charge(ChargeId,SchoolId,StudentFeeAccountId,FeeItemId,Amount,CurrencyCode,DueDate,Description,CreatedByUserId)VALUES(@id,@s,@account,@fee,@a,@currency,@d,@description,@u);", ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@account", SqlDbType.UniqueIdentifier, accountId), ("@fee", SqlDbType.UniqueIdentifier, x.FeeItemId), ("@a", SqlDbType.Decimal, x.Amount), ("@currency", SqlDbType.Char, currency), ("@d", SqlDbType.Date, x.Installments[0].DueDate.ToDateTime(TimeOnly.MinValue)), ("@description", SqlDbType.NVarChar, x.Description?.Trim()), ("@u", SqlDbType.UniqueIdentifier, a.Id)))
            await cmd.ExecuteNonQueryAsync(ct);
        await InsertPlan(c, t, school, id, x.Installments, ct);
        return id;
    }, ct);
    public Task<Guid> Schedule(AccountSession a, Guid school, Guid chargeId, ScheduleInput x, CancellationToken ct) => Write(a, school, "finance.manage", "finance.schedule.changed", x.RequestId, new
    {
        chargeId,
        input = x
    }, async (c, t, org, today) =>
    {
        var charge = await Charge(c, t, school, chargeId, ct);
        await Account(c, t, a, school, (Guid)charge["accountId"]!, today, ct, true);
        Revision((string)charge["revision"]!, x.Revision);
        if ((string)charge["storedStatus"]! is "cancelled" or "reversed" or "waived")
            throw new OperationProblem(409, "هذا الرسم مغلق.");
        Plan(x.Installments, Money(charge, "net"), (string)charge["currency"]!);
        await using var history = Command(c, t, "SELECT COUNT(*) FROM finance.PaymentAttempt pa JOIN finance.Installment i ON i.SchoolId=pa.SchoolId AND i.InstallmentId=pa.InstallmentId WHERE i.SchoolId=@s AND i.ChargeId=@c;", ("@s", SqlDbType.UniqueIdentifier, school), ("@c", SqlDbType.UniqueIdentifier, chargeId));
        if (Convert.ToInt32(await history.ExecuteScalarAsync(ct)) > 0)
            throw new OperationProblem(409, "لا يُستبدل جدول له سجل دفع. حافظ على تاريخه؛ يلزم مسار إعادة جدولة مالي معتمد لهذه الحالة.");
        await using (var remove = Command(c, t, "DELETE finance.Installment WHERE SchoolId=@s AND ChargeId=@c;UPDATE finance.Charge SET DueDate=@d WHERE SchoolId=@s AND ChargeId=@c;", ("@s", SqlDbType.UniqueIdentifier, school), ("@c", SqlDbType.UniqueIdentifier, chargeId), ("@d", SqlDbType.Date, x.Installments[0].DueDate.ToDateTime(TimeOnly.MinValue))))
            await remove.ExecuteNonQueryAsync(ct);
        await InsertPlan(c, t, school, chargeId, x.Installments, ct);
        return chargeId;
    }, ct);
    private static async Task Recalculate(SqlConnection c, SqlTransaction t, Guid school, Guid charge, CancellationToken ct)
    {
        var rows = await Rows(c, t, InstallmentQuery + " WHERE i.SchoolId=@s AND i.ChargeId=@c;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@c", SqlDbType.UniqueIdentifier, charge));
        foreach (var row in rows)
        {
            if ((string)row["storedStatus"]! == "cancelled")
                continue;
            var paid = Money(row, "paid");
            await using var cmd = Command(c, t, "UPDATE finance.Installment SET Status=@status WHERE SchoolId=@s AND InstallmentId=@i;", ("@status", SqlDbType.VarChar, paid == 0 ? "due" : paid >= Money(row, "amount") ? "paid" : "partially_paid"), ("@s", SqlDbType.UniqueIdentifier, school), ("@i", SqlDbType.UniqueIdentifier, row["id"]));
            await cmd.ExecuteNonQueryAsync(ct);
        }
        var ch = await Charge(c, t, school, charge, ct);
        if ((string)ch["storedStatus"]! is "cancelled" or "reversed")
            return;
        await using var update = Command(c, t, "UPDATE finance.Charge SET Status=@status WHERE SchoolId=@s AND ChargeId=@c;", ("@status", SqlDbType.VarChar, Money(ch, "net") == 0 ? "waived" : Money(ch, "paid") == 0 ? "open" : Money(ch, "balance") == 0 ? "paid" : "partially_paid"), ("@s", SqlDbType.UniqueIdentifier, school), ("@c", SqlDbType.UniqueIdentifier, charge));
        await update.ExecuteNonQueryAsync(ct);
    }
    public Task<Guid> Pay(AccountSession a, Guid school, Guid installment, PaymentInput x, CancellationToken ct) => Write(a, school, "finance.manage", "finance.payment.recorded", x.RequestId, new
    {
        installment,
        input = x
    }, async (c, t, org, today) =>
    {
        var rows = await Rows(c, t, InstallmentQuery + " WHERE i.SchoolId=@s AND i.InstallmentId=@i;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@i", SqlDbType.UniqueIdentifier, installment));
        if (rows.Count == 0)
            throw new OperationProblem(404, "القسط غير متاح.");
        var row = rows[0];
        var charge = await Charge(c, t, school, (Guid)row["chargeId"]!, ct);
        await Account(c, t, a, school, (Guid)charge["accountId"]!, today, ct, true);
        var currency = (string)charge["currency"]!;
        Amount(x.Amount, currency);
        OptionalText(x.Reference, 180);
        if (x.Method is not ("cash" or "bank_transfer") || x.Method == "bank_transfer" && string.IsNullOrWhiteSpace(x.Reference))
            throw new OperationProblem(400, "حدد وسيلة الاستلام، ومرجع التحويل البنكي إن وجد.");
        if ((string)row["storedStatus"]! == "cancelled" || (string)charge["storedStatus"]! is "cancelled" or "reversed" or "waived" || x.Amount > Money(row, "balance"))
            throw new OperationProblem(409, "المبلغ يتجاوز المتبقي أو القسط مغلق. حدّث الكشف.");
        var attempt = Guid.NewGuid();
        // The reference the cashier wrote (a voucher number) is kept; a cash payment without one gets a generated reference.
        var reference = string.IsNullOrWhiteSpace(x.Reference) ? "CASH-" + x.RequestId.ToString("N") : x.Reference.Trim();
        await using (var cmd = Command(c, t, "INSERT finance.PaymentAttempt(PaymentAttemptId,SchoolId,InstallmentId,ProviderCode,IdempotencyKey,Amount,CurrencyCode)VALUES(@id,@s,@i,@method,@key,@a,@currency);", ("@id", SqlDbType.UniqueIdentifier, attempt), ("@s", SqlDbType.UniqueIdentifier, school), ("@i", SqlDbType.UniqueIdentifier, installment), ("@method", SqlDbType.VarChar, "manual_" + x.Method), ("@key", SqlDbType.NVarChar, x.RequestId.ToString()), ("@a", SqlDbType.Decimal, x.Amount), ("@currency", SqlDbType.Char, currency)))
            await cmd.ExecuteNonQueryAsync(ct);
        Guid payment;
        await using (var cmd = Command(c, t, "EXEC finance.SettlePaymentAttempt @SchoolId=@s,@PaymentAttemptId=@id,@ActorUserId=@u,@ProviderReference=@r;", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, attempt), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@r", SqlDbType.NVarChar, reference)))
            payment = (Guid)(await cmd.ExecuteScalarAsync(ct))!;
        var receipt = Guid.NewGuid();
        var receiptToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        await using (var cmd = Command(c, t, "INSERT finance.Receipt(ReceiptId,SchoolId,PaymentId,Serial,VerificationTokenHash,EncryptedToken)VALUES(@id,@s,@p,@serial,@hash,@encrypted);", ("@id", SqlDbType.UniqueIdentifier, receipt), ("@s", SqlDbType.UniqueIdentifier, school), ("@p", SqlDbType.UniqueIdentifier, payment), ("@serial", SqlDbType.NVarChar, "AWN-" + today.ToString("yyyyMMdd") + "-" + receipt.ToString("N").ToUpperInvariant()), ("@hash", SqlDbType.Binary, SHA256.HashData(Encoding.UTF8.GetBytes(receiptToken))), ("@encrypted", SqlDbType.NVarChar, receiptTokens.Protect(receiptToken))))
            await cmd.ExecuteNonQueryAsync(ct);
        await Recalculate(c, t, school, (Guid)row["chargeId"]!, ct);
        return payment;
    }, ct);
    public async Task<object> Requests(AccountSession a, Guid school, int offset, int limit, CancellationToken ct)
    {
        RequireReader(a);
        School(a, school);
        Paging(offset, limit);
        if (a.Role == "parent")
            throw new OperationProblem(403, "طلبات الاعتماد داخلية.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, school, "finance.read", ct);
        var rows = await Rows(c, null, $"""
            SELECT r.ApprovalRequestId AS id,r.ChargeId AS chargeId,r.PaymentId AS paymentId,r.RequestType AS type,
                r.Amount AS amount,r.Reason AS reason,r.Status AS status,r.RequestedByUserId AS requestedBy,
                CONVERT(bit,CASE WHEN {OwnRequest} THEN 1 ELSE 0 END) AS isOwnRequest,
                r.CreatedAtUtc AS createdAt,r.DecisionNote AS decisionNote,r.DecidedAtUtc AS decidedAt,r.RowVersion AS revision,
                c.StudentFeeAccountId AS accountId,c.CurrencyCode AS currency,s.StudentNumber AS studentNumber,
                CONCAT(p.GivenName,N' ',p.FamilyName) AS studentName,u.Username AS requester,COUNT(*) OVER() AS total
            FROM finance.ApprovalRequest r JOIN finance.Charge c ON c.SchoolId=r.SchoolId AND c.ChargeId=r.ChargeId
            JOIN finance.StudentFeeAccount a ON a.SchoolId=c.SchoolId AND a.StudentFeeAccountId=c.StudentFeeAccountId
            JOIN people.StudentProfile s ON s.SchoolId=a.SchoolId AND s.StudentId=a.StudentId
            JOIN people.Person p ON p.PersonId=s.PersonId JOIN security.UserAccount u ON u.UserId=r.RequestedByUserId
            WHERE r.SchoolId=@s ORDER BY CASE WHEN r.Status='pending' THEN 0 ELSE 1 END,r.CreatedAtUtc DESC,r.ApprovalRequestId
            OFFSET @o ROWS FETCH NEXT @l ROWS ONLY;
            """, ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@o", SqlDbType.Int, offset), ("@l", SqlDbType.Int, limit));
        return new
        {
            records = rows,
            offset,
            limit,
            canApprove = await CanApprove(c, null, a, ct)
        };
    }
    public Task<Guid> Request(AccountSession a, Guid school, Guid chargeId, ApprovalInput x, CancellationToken ct) => Write(a, school, "finance.manage", "finance.approval.requested", x.RequestId, new
    {
        chargeId,
        input = x
    }, async (c, t, org, today) =>
    {
        var ch = await Charge(c, t, school, chargeId, ct);
        await Account(c, t, a, school, (Guid)ch["accountId"]!, today, ct, true);
        Amount(x.Amount, (string)ch["currency"]!);
        Text(x.Reason, 1000, "سبب الطلب");
        if (x.Type is not ("discount" or "refund" or "cancel_charge") || (x.Type == "refund") != (x.PaymentId is not null))
            throw new OperationProblem(400, "نوع الطلب أو الدفعة غير صالح.");
        await ValidateApproval(c, t, school, ch, x.Type, x.PaymentId, x.Amount, ct);
        var id = Guid.NewGuid();
        await using var cmd = Command(c, t, "INSERT finance.ApprovalRequest(ApprovalRequestId,SchoolId,ChargeId,PaymentId,RequestType,Amount,Reason,RequestedByUserId)VALUES(@id,@s,@c,@p,@type,@a,@reason,@u);", ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@c", SqlDbType.UniqueIdentifier, chargeId), ("@p", SqlDbType.UniqueIdentifier, x.PaymentId), ("@type", SqlDbType.VarChar, x.Type), ("@a", SqlDbType.Decimal, x.Amount), ("@reason", SqlDbType.NVarChar, x.Reason.Trim()), ("@u", SqlDbType.UniqueIdentifier, a.Id));
        await cmd.ExecuteNonQueryAsync(ct);
        return id;
    }, ct);
    private static async Task ValidateApproval(SqlConnection c, SqlTransaction t, Guid school, Dictionary<string, object?> ch, string type, Guid? payment, decimal amount, CancellationToken ct)
    {
        if ((string)ch["storedStatus"]! is "cancelled" or "reversed")
            throw new OperationProblem(409, "الرسم ملغى أو معكوس.");
        if (type == "refund")
        {
            var rows = await Rows(c, t, "SELECT p.Amount-COALESCE(rv.total,0) AS available FROM finance.Payment p JOIN finance.PaymentAttempt pa ON pa.SchoolId=p.SchoolId AND pa.PaymentAttemptId=p.PaymentAttemptId JOIN finance.Installment i ON i.SchoolId=pa.SchoolId AND i.InstallmentId=pa.InstallmentId OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) rv WHERE p.SchoolId=@s AND p.PaymentId=@p AND i.ChargeId=@c;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@p", SqlDbType.UniqueIdentifier, payment), ("@c", SqlDbType.UniqueIdentifier, ch["id"]));
            if (rows.Count == 0 || amount > Money(rows[0], "available"))
                throw new OperationProblem(409, "الإرجاع يتجاوز المتبقي من الدفعة أو الدفعة لا تخص هذا الرسم.");
        }
        else if (type == "cancel_charge")
        {
            if (Money(ch, "paid") != 0 || amount != Money(ch, "net"))
                throw new OperationProblem(409, "الإلغاء يتطلب عدم وجود سداد صافٍ وأن يساوي الطلب صافي الرسم الحالي.");
        }
        else if (amount > Money(ch, "balance"))
            throw new OperationProblem(409, "الخصم يتجاوز الرصيد غير المسدد الحالي.");
    }
    public Task<Guid> Decide(AccountSession a, Guid school, Guid request, DecisionInput x, CancellationToken ct) => Write(a, school, ApprovalPermission, "finance.approval.decided", x.RequestId, new
    {
        request,
        input = x
    }, async (c, t, org, today) =>
    {
        Text(x.Note, 1000, "ملاحظة القرار");
        if (x.Decision is not ("approved" or "rejected"))
            throw new OperationProblem(400, "القرار غير صالح.");
        var rows = await Rows(c, t, $"""
            SELECT r.ChargeId AS chargeId,r.PaymentId AS paymentId,r.RequestType AS type,r.Amount AS amount,
                r.Reason AS reason,r.Status AS status,r.RowVersion AS revision,
                CONVERT(bit,CASE WHEN {OwnRequest} THEN 1 ELSE 0 END) AS isOwnRequest
            FROM finance.ApprovalRequest r WITH(UPDLOCK,HOLDLOCK) WHERE r.SchoolId=@s AND r.ApprovalRequestId=@id;
            """, ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@id", SqlDbType.UniqueIdentifier, request));
        if (rows.Count == 0)
            throw new OperationProblem(404, "الطلب غير متاح.");
        var row = rows[0];
        if ((bool)row["isOwnRequest"]!)
            throw new OperationProblem(403, "لا يجوز اعتماد أو رفض طلب أعددته بنفسك.");
        Revision((string)row["revision"]!, x.Revision);
        if ((string)row["status"]! != "pending")
            throw new OperationProblem(409, "اتُّخذ قرار بشأن هذا الطلب سابقًا.");
        var chargeId = (Guid)row["chargeId"]!;
        var ch = await Charge(c, t, school, chargeId, ct);
        var type = (string)row["type"]!;
        var amount = Money(row, "amount");
        if (x.Decision == "approved")
        {
            await Account(c, t, a, school, (Guid)ch["accountId"]!, today, ct, true);
            await ValidateApproval(c, t, school, ch, type, (Guid?)row["paymentId"], amount, ct);
        }
        await using (var decision = Command(c, t, "UPDATE finance.ApprovalRequest SET Status=@status,DecidedByUserId=@u,DecidedAtUtc=SYSUTCDATETIME(),DecisionNote=@note WHERE SchoolId=@s AND ApprovalRequestId=@id;", ("@status", SqlDbType.VarChar, x.Decision), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@note", SqlDbType.NVarChar, x.Note.Trim()), ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, request)))
            await decision.ExecuteNonQueryAsync(ct);
        if (x.Decision == "approved")
        {
            if (type == "refund")
            {
                await using var cmd = Command(c, t, "EXEC finance.PostApprovedRefund @SchoolId=@s,@RequestId=@id,@ActorUserId=@u,@ActorGrantId=@grant,@SchoolDate=@date;",
                    ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, request), ("@u", SqlDbType.UniqueIdentifier, a.Id),
                    ("@grant", SqlDbType.UniqueIdentifier, a.GrantId), ("@date", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue)));
                await cmd.ExecuteNonQueryAsync(ct);
            }
            else
            {
                var installments = await Rows(c, t, InstallmentQuery + " WHERE i.SchoolId=@s AND i.ChargeId=@c AND i.Status<>'cancelled' ORDER BY i.DueDate DESC,i.SequenceNo DESC;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@c", SqlDbType.UniqueIdentifier, chargeId));
                var remaining = type == "cancel_charge" ? Money(ch, "net") : amount;
                foreach (var item in installments)
                {
                    var available = Money(item, "balance");
                    var take = Math.Min(available, remaining);
                    if (take <= 0)
                        continue;
                    var next = Money(item, "amount") - take;
                    await using var cmd = Command(c, t, "UPDATE finance.Installment SET Amount=CASE WHEN @next>0 THEN @next ELSE Amount END,Status=CASE WHEN @next=0 THEN 'cancelled' ELSE Status END WHERE SchoolId=@s AND InstallmentId=@id;", ("@next", SqlDbType.Decimal, next), ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, item["id"]));
                    await cmd.ExecuteNonQueryAsync(ct);
                    remaining -= take;
                }
                if (remaining != 0)
                    throw new OperationProblem(409, "خطة الأقساط لا تغطي العملية؛ راجع الكشف قبل الاعتماد.");
                if (type == "discount")
                {
                    await using var cmd = Command(c, t, "INSERT finance.ChargeAdjustment(SchoolId,ChargeId,AdjustmentType,Amount,Reason,ApprovedByUserId)VALUES(@s,@c,'discount',@a,@reason,@u);", ("@s", SqlDbType.UniqueIdentifier, school), ("@c", SqlDbType.UniqueIdentifier, chargeId), ("@a", SqlDbType.Decimal, amount), ("@reason", SqlDbType.NVarChar, row["reason"]), ("@u", SqlDbType.UniqueIdentifier, a.Id));
                    await cmd.ExecuteNonQueryAsync(ct);
                }
                else
                {
                    await using var cmd = Command(c, t, "UPDATE finance.Charge SET Status='cancelled' WHERE SchoolId=@s AND ChargeId=@c;", ("@s", SqlDbType.UniqueIdentifier, school), ("@c", SqlDbType.UniqueIdentifier, chargeId));
                    await cmd.ExecuteNonQueryAsync(ct);
                }
            }
            await Recalculate(c, t, school, chargeId, ct);
        }
        await Audit(c, t, a, school, org, "finance." + x.Decision, "finance.ApprovalRequest", request, new
        {
            type,
            amount,
            note = x.Note.Trim()
        }, ct);
        return request;
    }, ct);
    public async Task<object> Receipt(AccountSession a, Guid school, Guid receipt, CancellationToken ct)
    {
        RequireReader(a);
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "finance.read", ct);
        var rows = await Rows(c, t, "SELECT r.ReceiptId AS id,r.Serial AS serial,r.EncryptedToken AS token,r.IssuedAtUtc AS issuedAt,r.VoidedAtUtc AS voidedAt,r.VoidReason AS voidReason,p.PaymentId AS paymentId,p.Amount AS amount,p.CurrencyCode AS currency,p.ProviderReference AS reference,p.Status AS paymentStatus,pa.ProviderCode AS method,c.StudentFeeAccountId AS accountId,f.Name AS feeName,i.SequenceNo AS installmentNumber,COALESCE(rv.total,0) AS refunded FROM finance.Receipt r JOIN finance.Payment p ON p.SchoolId=r.SchoolId AND p.PaymentId=r.PaymentId JOIN finance.PaymentAttempt pa ON pa.SchoolId=p.SchoolId AND pa.PaymentAttemptId=p.PaymentAttemptId JOIN finance.Installment i ON i.SchoolId=pa.SchoolId AND i.InstallmentId=pa.InstallmentId JOIN finance.Charge c ON c.SchoolId=i.SchoolId AND c.ChargeId=i.ChargeId JOIN finance.FeeItem f ON f.SchoolId=c.SchoolId AND f.FeeItemId=c.FeeItemId OUTER APPLY(SELECT SUM(v.Amount) total FROM finance.PaymentReversal v WHERE v.SchoolId=p.SchoolId AND v.PaymentId=p.PaymentId) rv WHERE r.SchoolId=@s AND r.ReceiptId=@r;", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@r", SqlDbType.UniqueIdentifier, receipt));
        if (rows.Count == 0)
            throw new OperationProblem(404, "الإيصال غير متاح.");
        var row = rows[0];
        var account = await Account(c, t, a, school, (Guid)row["accountId"]!, scope.Today, ct);
        var zone = (string)(await Rows(c, t, "SELECT TimeZoneId AS zone FROM core.School WHERE SchoolId=@s;", ct, ("@s", SqlDbType.UniqueIdentifier, school)))[0]["zone"]!;
        await t.CommitAsync(ct);
        // The printed receipt states the school's local time, not UTC.
        row["issuedAtLocal"] = SchoolLocal((DateTime)row["issuedAt"]!, zone).ToString("yyyy/MM/dd HH:mm", System.Globalization.CultureInfo.InvariantCulture);
        string? verificationPath = null;
        if (row["token"] is string encrypted)
        {
            try { verificationPath = "/receipts/verify/" + receipt + "/" + receiptTokens.Unprotect(encrypted); }
            catch (CryptographicException) { throw new OperationProblem(503, "مفتاح التحقق من الإيصال غير متاح؛ راجع إعدادات حماية البيانات."); }
        }
        row.Remove("token");
        if (IsGeneratedCashReference(row["reference"] as string)) row["reference"] = null;
        return new
        {
            receipt = row,
            account,
            verificationPath
        };
    }

    // ---- Sibling discount (migration 059): school-defined policy, suggested discounts, independent approval ----
    private const string SiblingReasonPrefix = "خصم الإخوة";

    private static void RequireFinanceAdmin(AccountSession a)
    {
        if (a.SqlRole != "admin")
            throw new OperationProblem(403, "سياسة خصم الإخوة متاحة لمسؤول النظام فقط.");
    }

    private static async Task<Dictionary<string, object?>?> SiblingPolicyRow(SqlConnection c, SqlTransaction? t, Guid school, CancellationToken ct)
    {
        var rows = await Rows(c, t, "SELECT IsEnabled AS isEnabled,DiscountPercent AS discountPercent,StartsFromChild AS startsFromChild,SiblingOrder AS siblingOrder,UpdatedAtUtc AS updatedAt,RowVersion AS revision FROM finance.SiblingDiscountPolicy WHERE SchoolId=@s;", ct, ("@s", SqlDbType.UniqueIdentifier, school));
        return rows.Count == 0 ? null : rows[0];
    }

    /// <summary>Open charges on covered fee items for students who rank at or after the policy's starting child within a family.</summary>
    private static async Task<List<Dictionary<string, object?>>> SiblingSuggestions(SqlConnection c, SqlTransaction? t, Guid school, Guid year, Dictionary<string, object?> policy, DateOnly today, CancellationToken ct)
    {
        var order = (string)policy["siblingOrder"]! == "registration" ? "sp.CreatedAtUtc,sp.StudentNumber" : "COALESCE(p.DateOfBirth,'9999-12-31'),sp.StudentNumber";
        var sql = "WITH family AS (" +
            " SELECT DISTINCT sg.GuardianId,sg.StudentId FROM people.StudentGuardian sg" +
            " JOIN people.StudentProfile sp ON sp.SchoolId=sg.SchoolId AND sp.StudentId=sg.StudentId AND sp.Status='active'" +
            " WHERE sg.SchoolId=@s AND sg.Status='active' AND sg.ValidFrom<=@today AND (sg.ValidTo IS NULL OR sg.ValidTo>=@today)" +
            " AND EXISTS(SELECT 1 FROM finance.StudentFeeAccount fa WHERE fa.SchoolId=@s AND fa.StudentId=sg.StudentId AND fa.SchoolYearId=@year AND fa.Status='active'))," +
            " ranked AS (SELECT f.StudentId,ROW_NUMBER() OVER(PARTITION BY f.GuardianId ORDER BY " + order + ") AS childOrder,COUNT(*) OVER(PARTITION BY f.GuardianId) AS familySize" +
            " FROM family f JOIN people.StudentProfile sp ON sp.SchoolId=@s AND sp.StudentId=f.StudentId JOIN people.Person p ON p.PersonId=sp.PersonId)," +
            " eligible AS (SELECT StudentId,MAX(childOrder) AS childOrder,MAX(familySize) AS familySize FROM ranked GROUP BY StudentId HAVING MAX(childOrder)>=@from)" +
            " SELECT q.id AS chargeId,q.feeName,q.gross,q.balance,q.currency,q.dueDate,e.childOrder,e.familySize,sp.StudentId AS studentId,sp.StudentNumber AS studentNumber," +
            " COALESCE(NULLIF(per.PreferredName,N''),CONCAT(per.GivenName,N' ',per.FamilyName)) AS studentName,per.DateOfBirth AS dateOfBirth," +
            " (SELECT COUNT(*) FROM finance.ApprovalRequest pr WHERE pr.SchoolId=@s AND pr.ChargeId=q.id AND pr.RequestType='discount' AND pr.Reason LIKE @prefix) AS priorRequests" +
            " FROM (" + ChargeQuery + " WHERE x.SchoolId=@s AND x.Status IN('open','partially_paid')) q" +
            " JOIN finance.StudentFeeAccount fa ON fa.SchoolId=@s AND fa.StudentFeeAccountId=q.accountId AND fa.SchoolYearId=@year" +
            " JOIN eligible e ON e.StudentId=fa.StudentId" +
            " JOIN people.StudentProfile sp ON sp.SchoolId=@s AND sp.StudentId=fa.StudentId" +
            " JOIN people.Person per ON per.PersonId=sp.PersonId" +
            " WHERE q.balance>0 AND EXISTS(SELECT 1 FROM finance.SiblingDiscountFeeItem i WHERE i.SchoolId=@s AND i.FeeItemId=q.feeItemId)" +
            " AND NOT EXISTS(SELECT 1 FROM finance.ApprovalRequest r WHERE r.SchoolId=@s AND r.ChargeId=q.id AND r.RequestType='discount' AND r.Status IN('pending','approved') AND r.Reason LIKE @prefix)" +
            " ORDER BY studentName,q.dueDate;";
        var rows = await Rows(c, t, sql, ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@year", SqlDbType.UniqueIdentifier, year), ("@today", SqlDbType.Date, today.ToDateTime(TimeOnly.MinValue)), ("@from", SqlDbType.Int, Convert.ToInt32(policy["startsFromChild"])), ("@prefix", SqlDbType.NVarChar, SiblingReasonPrefix + "%"));
        var percent = Convert.ToDecimal(policy["discountPercent"]);
        foreach (var r in rows)
        {
            var digits = (string)r["currency"]! == "JOD" ? 3 : 2;
            var full = Math.Round(Money(r, "gross") * percent / 100m, digits, MidpointRounding.AwayFromZero);
            var amount = Math.Min(full, Money(r, "balance"));
            r["suggestedAmount"] = amount;
            r["capped"] = amount < full;
        }
        return rows.Where(r => Money(r, "suggestedAmount") > 0).ToList();
    }

    public async Task<object> SiblingDiscounts(AccountSession a, Guid school, Guid? yearId, CancellationToken ct)
    {
        RequireFinanceAdmin(a);
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, "finance.read", ct);
        var policy = await SiblingPolicyRow(c, null, school, ct);
        var items = await Rows(c, null, "SELECT f.FeeItemId AS id,f.Code AS code,f.Name AS name,CAST(CASE WHEN i.FeeItemId IS NULL THEN 0 ELSE 1 END AS bit) AS covered FROM finance.FeeItem f LEFT JOIN finance.SiblingDiscountFeeItem i ON i.SchoolId=f.SchoolId AND i.FeeItemId=f.FeeItemId WHERE f.SchoolId=@s AND f.Status='active' ORDER BY f.Name;", ct, ("@s", SqlDbType.UniqueIdentifier, school));
        var years = await Rows(c, null, "SELECT SchoolYearId AS id,Name AS name,Status AS status,StartDate AS startDate,EndDate AS endDate FROM core.SchoolYear WHERE SchoolId=@s ORDER BY StartDate DESC;", ct, ("@s", SqlDbType.UniqueIdentifier, school));
        if (yearId is not null && years.All(y => (Guid)y["id"]! != yearId))
            throw new OperationProblem(404, "السنة الدراسية غير متاحة.");
        var today = scope.Today;
        var year = yearId
            ?? years.Where(y => (DateOnly)y["startDate"]! <= today && (DateOnly)y["endDate"]! >= today).Select(y => (Guid?)y["id"]).FirstOrDefault()
            ?? years.Select(y => (Guid?)y["id"]).FirstOrDefault();
        var suggestions = policy is not null && (bool)policy["isEnabled"]! && year is Guid selected
            ? await SiblingSuggestions(c, null, school, selected, policy, scope.Today, ct)
            : [];
        return new { policy, feeItems = items, years, yearId = year, suggestions };
    }

    public async Task<object> SaveSiblingPolicy(AccountSession a, Guid school, SiblingPolicyInput x, CancellationToken ct)
    {
        RequireFinanceAdmin(a);
        School(a, school);
        if (x.DiscountPercent is <= 0 or > 100 || decimal.Round(x.DiscountPercent, 2) != x.DiscountPercent)
            throw new OperationProblem(400, "نسبة الخصم بين 0.01 و100 وبخانتين عشريتين كحد أقصى.");
        if (x.StartsFromChild is < 2 or > 10)
            throw new OperationProblem(400, "يبدأ الخصم من الابن الثاني حتى العاشر.");
        if (x.SiblingOrder is not ("birth_date" or "registration"))
            throw new OperationProblem(400, "طريقة ترتيب الإخوة غير صالحة.");
        var feeItems = (x.FeeItemIds ?? []).Distinct().ToList();
        if (x.IsEnabled && feeItems.Count == 0)
            throw new OperationProblem(400, "اختر بندًا ماليًا واحدًا على الأقل يشمله الخصم.");
        if (feeItems.Count > 100)
            throw new OperationProblem(400, "عدد البنود أكبر من المسموح.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "finance.manage", ct);
        var existing = await Rows(c, t, "SELECT RowVersion AS revision FROM finance.SiblingDiscountPolicy WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s;", ct, ("@s", SqlDbType.UniqueIdentifier, school));
        if (existing.Count > 0 && (string)existing[0]["revision"]! != x.Revision)
            throw new OperationProblem(409, "عدّل مستخدم آخر السياسة. حدّث الصفحة وأعد المحاولة.");
        foreach (var item in feeItems)
        {
            var found = await Rows(c, t, "SELECT 1 AS ok FROM finance.FeeItem WHERE SchoolId=@s AND FeeItemId=@f AND Status='active';", ct, ("@s", SqlDbType.UniqueIdentifier, school), ("@f", SqlDbType.UniqueIdentifier, item));
            if (found.Count == 0)
                throw new OperationProblem(400, "أحد البنود المالية غير متاح.");
        }
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@on", SqlDbType.Bit, x.IsEnabled), ("@pct", SqlDbType.Decimal, x.DiscountPercent), ("@from", SqlDbType.TinyInt, (byte)x.StartsFromChild), ("@order", SqlDbType.VarChar, x.SiblingOrder), ("@u", SqlDbType.UniqueIdentifier, a.Id) };
        await using (var cmd = Command(c, t, existing.Count == 0
            ? "INSERT finance.SiblingDiscountPolicy(SchoolId,IsEnabled,DiscountPercent,StartsFromChild,SiblingOrder,UpdatedByUserId)VALUES(@s,@on,@pct,@from,@order,@u);"
            : "UPDATE finance.SiblingDiscountPolicy SET IsEnabled=@on,DiscountPercent=@pct,StartsFromChild=@from,SiblingOrder=@order,UpdatedByUserId=@u,UpdatedAtUtc=SYSUTCDATETIME() WHERE SchoolId=@s;", ps))
            await cmd.ExecuteNonQueryAsync(ct);
        await using (var clear = Command(c, t, "DELETE finance.SiblingDiscountFeeItem WHERE SchoolId=@s;", ("@s", SqlDbType.UniqueIdentifier, school)))
            await clear.ExecuteNonQueryAsync(ct);
        foreach (var item in feeItems)
        {
            await using var add = Command(c, t, "INSERT finance.SiblingDiscountFeeItem(SchoolId,FeeItemId)VALUES(@s,@f);", ("@s", SqlDbType.UniqueIdentifier, school), ("@f", SqlDbType.UniqueIdentifier, item));
            await add.ExecuteNonQueryAsync(ct);
        }
        await Audit(c, t, a, school, scope.Org, "finance.sibling_policy.saved", "finance.SiblingDiscountPolicy", school, new { x.IsEnabled, x.DiscountPercent, x.StartsFromChild, x.SiblingOrder, feeItems }, ct);
        await t.CommitAsync(ct);
        return new { saved = true };
    }

    /// <summary>Turns selected suggestions into discount approval requests. Amounts are recomputed on the server.</summary>
    public async Task<object> RequestSiblingDiscounts(AccountSession a, Guid school, SiblingRequestInput x, CancellationToken ct)
    {
        RequireFinanceAdmin(a);
        School(a, school);
        var wanted = (x.ChargeIds ?? []).Distinct().ToList();
        if (wanted.Count is 0 or > 200)
            throw new OperationProblem(400, "اختر بين رسم واحد و200 رسم.");
        List<Dictionary<string, object?>> suggestions;
        Dictionary<string, object?> policy;
        await using (var c = accounts.Connect())
        {
            await c.OpenAsync(ct);
            var scope = await Scope(c, null, a, school, "finance.manage", ct);
            policy = await SiblingPolicyRow(c, null, school, ct) ?? throw new OperationProblem(409, "احفظ سياسة خصم الإخوة أولًا.");
            if (!(bool)policy["isEnabled"]!)
                throw new OperationProblem(409, "سياسة خصم الإخوة غير مفعلة.");
            suggestions = await SiblingSuggestions(c, null, school, x.YearId, policy, scope.Today, ct);
        }
        var created = new List<object>();
        var skipped = new List<object>();
        foreach (var chargeId in wanted)
        {
            var s = suggestions.FirstOrDefault(r => (Guid)r["chargeId"]! == chargeId);
            if (s is null)
            {
                skipped.Add(new { chargeId, reason = "لم يعد الرسم مؤهلًا أو له طلب خصم إخوة قائم." });
                continue;
            }
            var amount = Money(s, "suggestedAmount");
            var reason = $"{SiblingReasonPrefix} {Convert.ToDecimal(policy["discountPercent"]):0.##}% — الابن رقم {s["childOrder"]} من {s["familySize"]} في الأسرة وفق سياسة المدرسة.";
            // Deterministic request id: repeating the same click never creates a second request.
            // Prior (rejected) sibling requests change the key, so a new attempt after a rejection is a new request.
            var requestId = new Guid(SHA256.HashData(Encoding.UTF8.GetBytes($"sibling:{school}:{chargeId}:{amount}:{a.Id}:{s["priorRequests"]}"))[..16]);
            try
            {
                var id = await Request(a, school, chargeId, new ApprovalInput(requestId, "discount", null, amount, reason), ct);
                created.Add(new { chargeId, requestId = id, amount });
            }
            catch (OperationProblem e) { skipped.Add(new { chargeId, reason = e.Message }); }
        }
        return new { created, skipped };
    }

    /// <summary>Public check of a printed receipt. Reveals only serial, school, amount, date and validity.</summary>
    public async Task<object> VerifyReceipt(Guid id, string token, CancellationToken ct)
    {
        if (token.Length != 64 || !token.All(Uri.IsHexDigit))
            return new { valid = false, status = "invalid" };
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var rows = await Rows(c, null, "SELECT r.Serial AS serial,r.IssuedAtUtc AS issuedAt,r.VoidedAtUtc AS voidedAt,p.Amount AS amount,p.CurrencyCode AS currency,p.Status AS paymentStatus,sc.Name AS schoolName,sc.TimeZoneId AS zone FROM finance.Receipt r JOIN finance.Payment p ON p.SchoolId=r.SchoolId AND p.PaymentId=r.PaymentId JOIN core.School sc ON sc.SchoolId=r.SchoolId WHERE r.ReceiptId=@id AND r.VerificationTokenHash=@hash;", ct, ("@id", SqlDbType.UniqueIdentifier, id), ("@hash", SqlDbType.Binary, SHA256.HashData(Encoding.UTF8.GetBytes(token.ToUpperInvariant()))));
        if (rows.Count != 1)
            return new { valid = false, status = "invalid" };
        var r = rows[0];
        var payment = (string)r["paymentStatus"]!;
        var state = r["voidedAt"] is not null ? "voided" : payment is "reversed" or "refunded" ? "refunded" : payment == "partially_refunded" ? "partially_refunded" : "valid";
        return new { valid = state == "valid", status = state, serial = r["serial"], schoolName = r["schoolName"], amount = r["amount"], currency = r["currency"], issuedAt = r["issuedAt"], issuedDate = SchoolLocal((DateTime)r["issuedAt"]!, (string)r["zone"]!).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture) };
    }
}
