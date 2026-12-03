using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.HR;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ContractInput(
    Guid? Id,
    [Required] Guid EmployeeId,
    [Required, StringLength(80)] string ContractNumber,
    [Required, StringLength(30)] string ContractType,
    [Required] DateOnly StartDate,
    DateOnly? EndDate,
    [Required, StringLength(20)] string Status,
    Guid? DocumentFileObjectId,
    string? Revision = null
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalaryComponentInput(
    Guid? Id,
    [Required, StringLength(50)] string Code,
    [Required, StringLength(160)] string Name,
    [Required, StringLength(20)] string ComponentType
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record EmployeeSalaryComponentInput(
    Guid? Id,
    [Required] Guid EmployeeId,
    [Required] Guid SalaryComponentId,
    [Required] DateOnly EffectiveFrom,
    DateOnly? EffectiveTo,
    [Required, Range(0, 1000000)] decimal Amount,
    [Required, StringLength(3)] string CurrencyCode
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CreatePayrollRunInput(
    [Required] DateOnly PeriodStart,
    [Required] DateOnly PeriodEnd,
    [Required, Range(1, 120)] short RunNo,
    [Required, StringLength(3)] string CurrencyCode
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PayrollDecisionInput(
    [Required, StringLength(20)] string Action,
    [StringLength(1000)] string? Note
);

public sealed class PayrollService(SqlAccountStore accounts)
{
    private static Guid School(AccountSession a, Guid? requested) => OperationalSchool(a, requested);
    private static async Task<List<Dictionary<string, object?>>> QueryRows(
        SqlConnection c,
        SqlTransaction? t,
        string sql,
        CancellationToken ct,
        params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        var list = new List<Dictionary<string, object?>>();
        while (await rd.ReadAsync(ct))
        {
            var row = Row(rd);
            foreach (var k in row.Keys.ToArray())
            {
                if (row[k] is DateTime d)
                {
                    row[k] = DateTime.SpecifyKind(d, DateTimeKind.Utc);
                }
            }
            list.Add(row);
        }
        return list;
    }

    private static async Task<int> ExecCommand(
        SqlConnection c,
        SqlTransaction? t,
        string sql,
        CancellationToken ct,
        params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        return await cmd.ExecuteNonQueryAsync(ct);
    }

    // =========================================================================
    // 1. Contracts Management (إدارة عقود العمل للكادر)
    // =========================================================================

    public async Task<object> GetContracts(
        AccountSession a,
        Guid school,
        string? status,
        Guid? employeeId,
        int offset = 0,
        int limit = 50,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "contracts.read", ct);

        var where = "WHERE ec.SchoolId = @s ";
        var ps = new List<(string, SqlDbType, object)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@lim", SqlDbType.Int, Math.Clamp(limit, 1, 100)),
            ("@off", SqlDbType.Int, Math.Max(0, offset))
        };

        if (!string.IsNullOrWhiteSpace(status))
        {
            where += "AND ec.Status = @st ";
            ps.Add(("@st", SqlDbType.VarChar, status));
        }

        if (employeeId.HasValue)
        {
            where += "AND ec.EmployeeId = @empId ";
            ps.Add(("@empId", SqlDbType.UniqueIdentifier, employeeId.Value));
        }

        var sql =
            "SELECT ec.EmploymentContractId AS id, ec.EmployeeId AS employeeId, ec.ContractNumber AS contractNumber, " +
            "ec.ContractType AS contractType, ec.StartDate AS startDate, ec.EndDate AS endDate, ec.Status AS status, " +
            "ec.DocumentFileObjectId AS documentFileId, emp.EmployeeNumber AS employeeNumber, " +
            "CONCAT(p.GivenName, N' ', p.FamilyName) AS employeeName, ec.RowVersion AS revision " +
            "FROM hr.EmploymentContract ec " +
            "JOIN people.EmployeeProfile emp ON emp.SchoolId = ec.SchoolId AND emp.EmployeeId = ec.EmployeeId " +
            "JOIN people.Person p ON p.PersonId = emp.PersonId " +
            where +
            "ORDER BY ec.StartDate DESC " +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            "SELECT COUNT(*) AS total FROM hr.EmploymentContract ec " + where + ";";

        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (n, t, v) in ps)
            cmd.Parameters.Add(new SqlParameter(n, t) { Value = v });

        await using var r = await cmd.ExecuteReaderAsync(ct);
        var records = new List<Dictionary<string, object?>>();
        while (await r.ReadAsync(ct))
        {
            records.Add(new Dictionary<string, object?>
            {
                ["id"] = r.GetGuid(0),
                ["employeeId"] = r.GetGuid(1),
                ["contractNumber"] = r.GetString(2),
                ["contractType"] = r.GetString(3),
                ["startDate"] = DateOnly.FromDateTime(r.GetDateTime(4)),
                ["endDate"] = r.IsDBNull(5) ? null : DateOnly.FromDateTime(r.GetDateTime(5)),
                ["status"] = r.GetString(6),
                ["documentFileId"] = r.IsDBNull(7) ? null : r.GetGuid(7),
                ["employeeNumber"] = r.GetString(8),
                ["employeeName"] = r.GetString(9),
                ["revision"] = Convert.ToBase64String((byte[])r.GetValue(10))
            });
        }

        var total = 0;
        if (await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        return new { records, total, offset, limit };
    }

    public async Task<object> GetContract(AccountSession a, Guid school, Guid contractId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "contracts.read", ct);

        var rows = await QueryRows(
            c, null,
            "SELECT ec.EmploymentContractId AS id, ec.EmployeeId AS employeeId, ec.ContractNumber AS contractNumber, " +
            "ec.ContractType AS contractType, ec.StartDate AS startDate, ec.EndDate AS endDate, ec.Status AS status, " +
            "ec.DocumentFileObjectId AS documentFileId, emp.EmployeeNumber AS employeeNumber, " +
            "CONCAT(p.GivenName, N' ', p.FamilyName) AS employeeName, ec.RowVersion AS revision " +
            "FROM hr.EmploymentContract ec " +
            "JOIN people.EmployeeProfile emp ON emp.SchoolId = ec.SchoolId AND emp.EmployeeId = ec.EmployeeId " +
            "JOIN people.Person p ON p.PersonId = emp.PersonId " +
            "WHERE ec.SchoolId = @s AND ec.EmploymentContractId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, contractId));

        if (rows.Count == 0)
            throw new OperationProblem(404, "عقد العمل غير موجود.");

        return rows[0];
    }

    public async Task<object> SaveContract(AccountSession a, Guid school, ContractInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.ContractNumber, 80, "رقم العقد");

        if (x.Status is not ("draft" or "active" or "expired" or "terminated" or "archived"))
            throw new OperationProblem(400, "حالة العقد غير صالحة.");

        if (x.EndDate.HasValue && x.StartDate > x.EndDate.Value)
            throw new OperationProblem(400, "تاريخ بداية العقد لا يمكن أن يتجاوز تاريخ نهايته.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "contracts.manage", ct);

        // Verify employee exists in school
        var empExists = await QueryRows(
            c, t,
            "SELECT 1 FROM people.EmployeeProfile WHERE SchoolId = @s AND EmployeeId = @emp;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@emp", SqlDbType.UniqueIdentifier, x.EmployeeId));

        if (empExists.Count == 0)
            throw new OperationProblem(404, "ملف الموظف المحدد غير موجود في هذه المدرسة.");

        Guid contractId;
        if (x.Id.HasValue)
        {
            contractId = x.Id.Value;
            var existingRows = await QueryRows(
                c, t,
                "SELECT RowVersion AS revision FROM hr.EmploymentContract WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND EmploymentContractId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, contractId));

            if (existingRows.Count == 0)
                throw new OperationProblem(404, "عقد العمل المراد تعديله غير موجود.");

            Revision((string?)existingRows[0]["revision"], x.Revision);

            var rows = await ExecCommand(
                c, t,
                "UPDATE hr.EmploymentContract SET " +
                "ContractNumber = @num, ContractType = @type, StartDate = @start, EndDate = @end, " +
                "Status = @st, DocumentFileObjectId = @doc " +
                "WHERE SchoolId = @s AND EmploymentContractId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, contractId),
                ("@num", SqlDbType.NVarChar, x.ContractNumber.Trim()),
                ("@type", SqlDbType.VarChar, x.ContractType.Trim()),
                ("@start", SqlDbType.Date, x.StartDate.ToDateTime(TimeOnly.MinValue)),
                ("@end", SqlDbType.Date, x.EndDate.HasValue ? x.EndDate.Value.ToDateTime(TimeOnly.MinValue) : DBNull.Value),
                ("@st", SqlDbType.VarChar, x.Status),
                ("@doc", SqlDbType.UniqueIdentifier, (object?)x.DocumentFileObjectId ?? DBNull.Value));

            await Audit(c, t, a, schoolId, scope.Org, "contract.updated", "hr.EmploymentContract", contractId, new { x.ContractNumber, x.Status }, ct);
        }
        else
        {
            contractId = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT hr.EmploymentContract (EmploymentContractId, SchoolId, EmployeeId, ContractNumber, ContractType, StartDate, EndDate, Status, DocumentFileObjectId) " +
                "VALUES (@id, @s, @emp, @num, @type, @start, @end, @st, @doc);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, contractId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@emp", SqlDbType.UniqueIdentifier, x.EmployeeId),
                ("@num", SqlDbType.NVarChar, x.ContractNumber.Trim()),
                ("@type", SqlDbType.VarChar, x.ContractType.Trim()),
                ("@start", SqlDbType.Date, x.StartDate.ToDateTime(TimeOnly.MinValue)),
                ("@end", SqlDbType.Date, x.EndDate.HasValue ? x.EndDate.Value.ToDateTime(TimeOnly.MinValue) : DBNull.Value),
                ("@st", SqlDbType.VarChar, x.Status),
                ("@doc", SqlDbType.UniqueIdentifier, (object?)x.DocumentFileObjectId ?? DBNull.Value));

            await Audit(c, t, a, schoolId, scope.Org, "contract.created", "hr.EmploymentContract", contractId, new { x.ContractNumber, x.Status }, ct);
        }

        var savedRow = await QueryRows(
            c, t,
            "SELECT RowVersion AS revision FROM hr.EmploymentContract WHERE SchoolId = @s AND EmploymentContractId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, contractId));

        await t.CommitAsync(ct);
        return new { id = contractId, status = x.Status, revision = savedRow.Count > 0 ? savedRow[0]["revision"] : null };
    }

    // =========================================================================
    // 2. Salary Components & Compensation (مكونات وبنود الرواتب للكادر)
    // =========================================================================

    public async Task<object> GetSalaryComponents(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "contracts.read", ct);

        var rows = await QueryRows(
            c, null,
            "SELECT SalaryComponentId AS id, Code AS code, Name AS name, ComponentType AS componentType " +
            "FROM hr.SalaryComponent " +
            "WHERE SchoolId = @s " +
            "ORDER BY ComponentType, Name;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        return new { records = rows };
    }

    public async Task<object> SaveSalaryComponent(AccountSession a, Guid school, SalaryComponentInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.Code, 50, "رمز البند");
        Text(x.Name, 160, "اسم البند");

        if (x.ComponentType is not ("earning" or "deduction"))
            throw new OperationProblem(400, "نوع البند يجب أن يكون إما earning (استحقاق) أو deduction (استقطاع).");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "contracts.manage", ct);

        Guid componentId;
        if (x.Id.HasValue)
        {
            componentId = x.Id.Value;
            var rows = await ExecCommand(
                c, t,
                "UPDATE hr.SalaryComponent SET Code = @code, Name = @name, ComponentType = @type " +
                "WHERE SchoolId = @s AND SalaryComponentId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, componentId),
                ("@code", SqlDbType.NVarChar, x.Code.Trim()),
                ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                ("@type", SqlDbType.VarChar, x.ComponentType));

            if (rows == 0)
                throw new OperationProblem(404, "بند الراتب المراد تعديله غير موجود.");

            await Audit(c, t, a, schoolId, scope.Org, "salary.component.updated", "hr.SalaryComponent", componentId, new { x.Code, x.Name }, ct);
        }
        else
        {
            componentId = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT hr.SalaryComponent (SalaryComponentId, SchoolId, Code, Name, ComponentType) " +
                "VALUES (@id, @s, @code, @name, @type);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, componentId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@code", SqlDbType.NVarChar, x.Code.Trim()),
                ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                ("@type", SqlDbType.VarChar, x.ComponentType));

            await Audit(c, t, a, schoolId, scope.Org, "salary.component.created", "hr.SalaryComponent", componentId, new { x.Code, x.Name }, ct);
        }

        await t.CommitAsync(ct);
        return new { id = componentId, code = x.Code };
    }

    // Active staff for picking a contract holder and setting salary items, with what each still lacks for payroll.
    public async Task<object> GetPayrollEmployees(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, schoolId, "contracts.read", ct);

        var rows = await QueryRows(
            c, null,
            "SELECT emp.EmployeeId AS id, emp.EmployeeNumber AS employeeNumber, CONCAT(p.GivenName, N' ', p.FamilyName) AS name, " +
            "CAST(CASE WHEN EXISTS (SELECT 1 FROM hr.EmploymentContract ec WHERE ec.SchoolId = emp.SchoolId AND ec.EmployeeId = emp.EmployeeId " +
            "AND ec.Status = 'active' AND ec.StartDate <= @today AND (ec.EndDate IS NULL OR ec.EndDate >= @today)) THEN 1 ELSE 0 END AS bit) AS hasContract, " +
            "(SELECT COUNT(*) FROM hr.EmployeeSalaryComponent esc WHERE esc.SchoolId = emp.SchoolId AND esc.EmployeeId = emp.EmployeeId " +
            "AND esc.EffectiveFrom <= @today AND (esc.EffectiveTo IS NULL OR esc.EffectiveTo >= @today)) AS currentItems " +
            "FROM people.EmployeeProfile emp JOIN people.Person p ON p.PersonId = emp.PersonId " +
            "WHERE emp.SchoolId = @s AND emp.EmploymentStatus = 'active' " +
            "ORDER BY p.FamilyName, p.GivenName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)));

        return new { records = rows, today = scope.Today };
    }

    public async Task<object> GetEmployeeSalaryComponents(AccountSession a, Guid school, Guid employeeId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "contracts.read", ct);

        var rows = await QueryRows(
            c, null,
            "SELECT esc.EmployeeSalaryComponentId AS id, esc.EmployeeId AS employeeId, esc.SalaryComponentId AS componentId, " +
            "sc.Code AS code, sc.Name AS name, sc.ComponentType AS componentType, " +
            "esc.Amount AS amount, esc.CurrencyCode AS currencyCode, " +
            "esc.EffectiveFrom AS effectiveFrom, esc.EffectiveTo AS effectiveTo " +
            "FROM hr.EmployeeSalaryComponent esc " +
            "JOIN hr.SalaryComponent sc ON sc.SchoolId = esc.SchoolId AND sc.SalaryComponentId = esc.SalaryComponentId " +
            "WHERE esc.SchoolId = @s AND esc.EmployeeId = @emp " +
            "ORDER BY sc.ComponentType, sc.Name;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@emp", SqlDbType.UniqueIdentifier, employeeId));

        return new { records = rows };
    }

    public async Task<object> AssignEmployeeSalaryComponent(AccountSession a, Guid school, EmployeeSalaryComponentInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        if (x.EffectiveTo.HasValue && x.EffectiveFrom > x.EffectiveTo.Value)
            throw new OperationProblem(400, "تاريخ سريان البند لا يمكن أن يتجاوز تاريخ انتهائه.");

        if (x.Amount < 0)
            throw new OperationProblem(400, "مبلغ البند لا يمكن أن يكون سالباً.");

        var currency = x.CurrencyCode.Trim().ToUpperInvariant();
        if (currency.Length != 3)
            throw new OperationProblem(400, "رمز العملة يجب أن يتكون من 3 أحرف (مثال: JOD).");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "contracts.manage", ct);
        // Nobody sets their own pay (a second account of the same person included); otherwise a payroll approver
        // who also manages contracts could raise their own salary and then approve the run that pays it.
        var own = await QueryRows(c, t,
            "SELECT 1 AS own FROM people.EmployeeProfile e JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE e.SchoolId=@s AND e.EmployeeId=@emp AND u.UserId=@u;",
            ct, ("@s", SqlDbType.UniqueIdentifier, schoolId), ("@emp", SqlDbType.UniqueIdentifier, x.EmployeeId), ("@u", SqlDbType.UniqueIdentifier, a.Id));
        if (own.Count > 0)
            throw new OperationProblem(403, "لا يجوز لك تعديل بنود راتبك؛ يعدّلها مسؤول آخر.");

        // Calculation refuses two values of one component in a period, so the overlap is refused here, when it
        // is entered, instead of at the month's end.
        var overlapping = await QueryRows(c, t,
            "SELECT TOP(1) EffectiveFrom AS effectiveFrom FROM hr.EmployeeSalaryComponent WITH(UPDLOCK,HOLDLOCK) " +
            "WHERE SchoolId=@s AND EmployeeId=@emp AND SalaryComponentId=@comp AND (@id IS NULL OR EmployeeSalaryComponentId<>@id) " +
            "AND EffectiveFrom<=COALESCE(@to,'99991231') AND COALESCE(EffectiveTo,'99991231')>=@from;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@emp", SqlDbType.UniqueIdentifier, x.EmployeeId),
            ("@comp", SqlDbType.UniqueIdentifier, x.SalaryComponentId),
            ("@id", SqlDbType.UniqueIdentifier, x.Id.HasValue ? x.Id.Value : DBNull.Value),
            ("@from", SqlDbType.Date, x.EffectiveFrom.ToDateTime(TimeOnly.MinValue)),
            ("@to", SqlDbType.Date, x.EffectiveTo.HasValue ? x.EffectiveTo.Value.ToDateTime(TimeOnly.MinValue) : DBNull.Value));
        if (overlapping.Count > 0)
            throw new OperationProblem(409, "للموظف قيمة سارية لهذا البند في الفترة نفسها. عدّل القيمة القائمة أو أنهِ سريانها قبل إضافة قيمة جديدة.");

        Guid escId;
        if (x.Id.HasValue)
        {
            escId = x.Id.Value;
            var rows = await ExecCommand(
                c, t,
                "UPDATE hr.EmployeeSalaryComponent SET " +
                "SalaryComponentId = @comp, EffectiveFrom = @from, EffectiveTo = @to, Amount = @amt, CurrencyCode = @curr " +
                "WHERE SchoolId = @s AND EmployeeSalaryComponentId = @id AND EmployeeId = @emp;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, escId),
                ("@emp", SqlDbType.UniqueIdentifier, x.EmployeeId),
                ("@comp", SqlDbType.UniqueIdentifier, x.SalaryComponentId),
                ("@from", SqlDbType.Date, x.EffectiveFrom.ToDateTime(TimeOnly.MinValue)),
                ("@to", SqlDbType.Date, x.EffectiveTo.HasValue ? x.EffectiveTo.Value.ToDateTime(TimeOnly.MinValue) : DBNull.Value),
                ("@amt", SqlDbType.Decimal, x.Amount),
                ("@curr", SqlDbType.Char, currency));

            if (rows == 0)
                throw new OperationProblem(404, "بند الراتب للموظف غير موجود.");

            await Audit(c, t, a, schoolId, scope.Org, "employee.salary.updated", "hr.EmployeeSalaryComponent", escId, new { x.Amount, currency }, ct);
        }
        else
        {
            escId = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT hr.EmployeeSalaryComponent (EmployeeSalaryComponentId, SchoolId, EmployeeId, SalaryComponentId, EffectiveFrom, EffectiveTo, Amount, CurrencyCode) " +
                "VALUES (@id, @s, @emp, @comp, @from, @to, @amt, @curr);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, escId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@emp", SqlDbType.UniqueIdentifier, x.EmployeeId),
                ("@comp", SqlDbType.UniqueIdentifier, x.SalaryComponentId),
                ("@from", SqlDbType.Date, x.EffectiveFrom.ToDateTime(TimeOnly.MinValue)),
                ("@to", SqlDbType.Date, x.EffectiveTo.HasValue ? x.EffectiveTo.Value.ToDateTime(TimeOnly.MinValue) : DBNull.Value),
                ("@amt", SqlDbType.Decimal, x.Amount),
                ("@curr", SqlDbType.Char, currency));

            await Audit(c, t, a, schoolId, scope.Org, "employee.salary.assigned", "hr.EmployeeSalaryComponent", escId, new { x.Amount, currency }, ct);
        }

        await t.CommitAsync(ct);
        return new { id = escId };
    }

    // =========================================================================
    // 3. Payroll Runs & Calculation (مسيرات الرواتب واحتسابها واعتمادها)
    // =========================================================================

    public async Task<object> GetPayrollRuns(
        AccountSession a,
        Guid school,
        string? status,
        int offset = 0,
        int limit = 50,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "payroll.read", ct);

        var where = "WHERE pr.SchoolId = @s ";
        var ps = new List<(string, SqlDbType, object)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@lim", SqlDbType.Int, Math.Clamp(limit, 1, 100)),
            ("@off", SqlDbType.Int, Math.Max(0, offset)),
            ("@viewer", SqlDbType.UniqueIdentifier, a.Id),
            ("@canManage", SqlDbType.Bit, await awn_mvc.AccountManagement.SqlPermissionGate.AllowsAsync(c, null, a, "payroll.manage", ct))
        };

        if (!string.IsNullOrWhiteSpace(status))
        {
            where += "AND pr.Status = @st ";
            ps.Add(("@st", SqlDbType.VarChar, status));
        }

        var sql =
            "SELECT pr.PayrollRunId AS id, pr.PeriodStart AS periodStart, pr.PeriodEnd AS periodEnd, " +
            "pr.RunNo AS runNo, pr.CurrencyCode AS currencyCode, pr.Status AS status, " +
            "pr.ApprovedAtUtc AS approvedAt, pr.CreatedAtUtc AS createdAt, " +
            "CONCAT(p.GivenName, N' ', p.FamilyName) AS approvedByName, " +
            "COALESCE(SUM(prl.GrossAmount), 0) AS totalGross, " +
            "COALESCE(SUM(prl.DeductionAmount), 0) AS totalDeduction, " +
            "COALESCE(SUM(prl.NetAmount), 0) AS totalNet, " +
            "COUNT(prl.PayrollRunLineId) AS employeeCount, " +
            "CONVERT(bit, CASE WHEN @canManage = 1 AND pr.Status = 'submitted' THEN 1 - hr.IsPayrollPreparer(@s, pr.PayrollRunId, @viewer) ELSE 0 END) AS canApprove " +
            "FROM hr.PayrollRun pr " +
            "LEFT JOIN security.UserAccount u ON u.UserId = pr.ApprovedByUserId " +
            "LEFT JOIN people.Person p ON p.PersonId = u.PersonId " +
            "LEFT JOIN hr.PayrollRunLine prl ON prl.SchoolId = pr.SchoolId AND prl.PayrollRunId = pr.PayrollRunId " +
            where +
            "GROUP BY pr.PayrollRunId, pr.PeriodStart, pr.PeriodEnd, pr.RunNo, pr.CurrencyCode, pr.Status, pr.ApprovedAtUtc, pr.CreatedAtUtc, p.GivenName, p.FamilyName " +
            "ORDER BY pr.PeriodStart DESC, pr.RunNo DESC " +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            "SELECT COUNT(*) AS total FROM hr.PayrollRun pr " + where + ";";

        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (n, t, v) in ps)
            cmd.Parameters.Add(new SqlParameter(n, t) { Value = v });

        await using var r = await cmd.ExecuteReaderAsync(ct);
        var records = new List<Dictionary<string, object?>>();
        while (await r.ReadAsync(ct))
        {
            records.Add(new Dictionary<string, object?>
            {
                ["id"] = r.GetGuid(0),
                ["periodStart"] = DateOnly.FromDateTime(r.GetDateTime(1)),
                ["periodEnd"] = DateOnly.FromDateTime(r.GetDateTime(2)),
                ["runNo"] = r.GetInt16(3),
                ["currencyCode"] = r.GetString(4),
                ["status"] = r.GetString(5),
                ["approvedAt"] = r.IsDBNull(6) ? null : r.GetDateTime(6),
                ["createdAt"] = r.GetDateTime(7),
                ["approvedByName"] = r.IsDBNull(8) ? null : r.GetString(8),
                ["totalGross"] = r.GetDecimal(9),
                ["totalDeduction"] = r.GetDecimal(10),
                ["totalNet"] = r.GetDecimal(11),
                ["employeeCount"] = r.GetInt32(12),
                ["canApprove"] = r.GetBoolean(13)
            });
        }

        var total = 0;
        if (await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        return new { records, total, offset, limit };
    }

    // Active employees a run for this period leaves out: no salary item is in force during the period.
    // hasContract tells the preparer whether the contract or only its salary items are missing.
    private static Task<List<Dictionary<string, object?>>> UnpaidEmployees(SqlConnection c, SqlTransaction? t, Guid schoolId, object periodStart, object periodEnd, CancellationToken ct) =>
        QueryRows(
            c, t,
            "SELECT emp.EmployeeId AS employeeId, emp.EmployeeNumber AS employeeNumber, CONCAT(p.GivenName, N' ', p.FamilyName) AS employeeName, " +
            "CAST(CASE WHEN EXISTS (SELECT 1 FROM hr.EmploymentContract ec WHERE ec.SchoolId = emp.SchoolId AND ec.EmployeeId = emp.EmployeeId " +
            "AND ec.Status = 'active' AND ec.StartDate <= @pEnd AND (ec.EndDate IS NULL OR ec.EndDate >= @pStart)) THEN 1 ELSE 0 END AS bit) AS hasContract " +
            "FROM people.EmployeeProfile emp JOIN people.Person p ON p.PersonId = emp.PersonId " +
            "WHERE emp.SchoolId = @s AND emp.EmploymentStatus = 'active' " +
            "AND NOT EXISTS (SELECT 1 FROM hr.EmployeeSalaryComponent esc WHERE esc.SchoolId = emp.SchoolId AND esc.EmployeeId = emp.EmployeeId " +
            "AND esc.EffectiveFrom <= @pEnd AND (esc.EffectiveTo IS NULL OR esc.EffectiveTo >= @pStart)) " +
            "ORDER BY p.FamilyName, p.GivenName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@pStart", SqlDbType.Date, periodStart),
            ("@pEnd", SqlDbType.Date, periodEnd));

    public async Task<object> GetPayrollRun(AccountSession a, Guid school, Guid runId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "payroll.read", ct);

        var runRows = await QueryRows(
            c, null,
            "SELECT pr.PayrollRunId AS id, pr.PeriodStart AS periodStart, pr.PeriodEnd AS periodEnd, " +
            "pr.RunNo AS runNo, pr.CurrencyCode AS currencyCode, pr.Status AS status, " +
            "pr.ApprovedByUserId AS approvedByUserId, pr.ApprovedAtUtc AS approvedAt, pr.CreatedAtUtc AS createdAt, " +
            "CONCAT(p.GivenName, N' ', p.FamilyName) AS approvedByName " +
            "FROM hr.PayrollRun pr " +
            "LEFT JOIN security.UserAccount u ON u.UserId = pr.ApprovedByUserId " +
            "LEFT JOIN people.Person p ON p.PersonId = u.PersonId " +
            "WHERE pr.SchoolId = @s AND pr.PayrollRunId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, runId));

        if (runRows.Count == 0)
            throw new OperationProblem(404, "مسير الرواتب غير موجود.");

        var lineRows = await QueryRows(
            c, null,
            "SELECT prl.PayrollRunLineId AS id, prl.EmployeeId AS employeeId, emp.EmployeeNumber AS employeeNumber, " +
            "CONCAT(p.GivenName, N' ', p.FamilyName) AS employeeName, " +
            "prl.GrossAmount AS grossAmount, prl.DeductionAmount AS deductionAmount, prl.NetAmount AS netAmount, " +
            "prl.CurrencyCode AS currencyCode, prl.BreakdownJson AS breakdownJson " +
            "FROM hr.PayrollRunLine prl " +
            "JOIN people.EmployeeProfile emp ON emp.SchoolId = prl.SchoolId AND emp.EmployeeId = prl.EmployeeId " +
            "JOIN people.Person p ON p.PersonId = emp.PersonId " +
            "WHERE prl.SchoolId = @s AND prl.PayrollRunId = @id " +
            "ORDER BY p.FamilyName, p.GivenName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, runId));

        // While the run can still be recalculated, show who it would leave out.
        var excluded = runRows[0]["status"] is "draft" or "calculated"
            ? await UnpaidEmployees(c, null, schoolId, runRows[0]["periodStart"]!, runRows[0]["periodEnd"]!, ct)
            : new List<Dictionary<string, object?>>();

        return new
        {
            run = runRows[0],
            lines = lineRows,
            excluded
        };
    }

    public async Task<object> CreatePayrollRun(AccountSession a, Guid school, CreatePayrollRunInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        if (x.PeriodStart > x.PeriodEnd)
            throw new OperationProblem(400, "تاريخ بداية الفترة لا يمكن أن يتجاوز تاريخ نهايتها.");

        var currency = x.CurrencyCode.Trim().ToUpperInvariant();
        if (currency.Length != 3)
            throw new OperationProblem(400, "رمز العملة يجب أن يتكون من 3 أحرف (مثال: JOD).");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "payroll.manage", ct);

        var runId = Guid.NewGuid();

        await using var cmd = c.CreateCommand();
        cmd.CommandText = "hr.CreatePayrollRun";
        cmd.CommandType = CommandType.StoredProcedure;
        cmd.Parameters.Add(new SqlParameter("@SchoolId", SqlDbType.UniqueIdentifier) { Value = schoolId });
        cmd.Parameters.Add(new SqlParameter("@PeriodStart", SqlDbType.Date) { Value = x.PeriodStart.ToDateTime(TimeOnly.MinValue) });
        cmd.Parameters.Add(new SqlParameter("@PeriodEnd", SqlDbType.Date) { Value = x.PeriodEnd.ToDateTime(TimeOnly.MinValue) });
        cmd.Parameters.Add(new SqlParameter("@RunNo", SqlDbType.SmallInt) { Value = x.RunNo });
        cmd.Parameters.Add(new SqlParameter("@CurrencyCode", SqlDbType.Char, 3) { Value = currency });
        cmd.Parameters.Add(new SqlParameter("@ActorUserId", SqlDbType.UniqueIdentifier) { Value = a.Id });

        var outParam = new SqlParameter("@PayrollRunId", SqlDbType.UniqueIdentifier)
        {
            Direction = ParameterDirection.InputOutput,
            Value = runId
        };
        cmd.Parameters.Add(outParam);

        await cmd.ExecuteNonQueryAsync(ct);

        return new { id = runId, status = "draft" };
    }

    public async Task<object> CalculatePayroll(AccountSession a, Guid school, Guid runId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "payroll.manage", ct);

        // Fetch run details and verify status is draft or calculated
        var runRows = await QueryRows(
            c, t,
            "SELECT PayrollRunId, PeriodStart, PeriodEnd, CurrencyCode, Status " +
            "FROM hr.PayrollRun WITH (UPDLOCK, HOLDLOCK) " +
            "WHERE SchoolId = @s AND PayrollRunId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, runId));

        if (runRows.Count == 0)
            throw new OperationProblem(404, "مسير الرواتب غير موجود.");

        var run = runRows[0];
        var status = (string)run["Status"]!;
        if (status is not ("draft" or "calculated"))
            throw new OperationProblem(400, "لا يمكن إعادة احتساب مسير رواتب تم تقديمه أو اعتماده أو صرفه.");

        var periodStart = run["PeriodStart"] is DateOnly dStart
            ? dStart.ToDateTime(TimeOnly.MinValue)
            : Convert.ToDateTime(run["PeriodStart"]!);
        var periodEnd = run["PeriodEnd"] is DateOnly dEnd
            ? dEnd.ToDateTime(TimeOnly.MinValue)
            : Convert.ToDateTime(run["PeriodEnd"]!);
        var currencyCode = ((string)run["CurrencyCode"]!).Trim();

        // 1. Delete existing lines for this run
        await ExecCommand(
            c, t,
            "DELETE FROM hr.PayrollRunLine WHERE SchoolId = @s AND PayrollRunId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, runId));

        // 2. Fetch active employees with active salary components during the period
        var compRows = await QueryRows(
            c, t,
            "SELECT esc.EmployeeId, esc.SalaryComponentId, esc.EffectiveFrom, esc.EffectiveTo, sc.Code, sc.Name, sc.ComponentType, esc.Amount, esc.CurrencyCode " +
            "FROM hr.EmployeeSalaryComponent esc " +
            "JOIN hr.SalaryComponent sc ON sc.SchoolId = esc.SchoolId AND sc.SalaryComponentId = esc.SalaryComponentId " +
            "JOIN people.EmployeeProfile emp ON emp.SchoolId = esc.SchoolId AND emp.EmployeeId = esc.EmployeeId " +
            "WHERE esc.SchoolId = @s " +
            "AND emp.EmploymentStatus = 'active' " +
            "AND esc.EffectiveFrom <= @pEnd " +
            "AND (esc.EffectiveTo IS NULL OR esc.EffectiveTo >= @pStart) " +
            "ORDER BY esc.EmployeeId, sc.ComponentType, sc.Code;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@pStart", SqlDbType.Date, periodStart),
            ("@pEnd", SqlDbType.Date, periodEnd));

        // Group components by employee
        var employeeGroups = compRows.GroupBy(r => (Guid)r["EmployeeId"]!);
        var insertedLinesCount = 0;
        var pStartDate = DateOnly.FromDateTime(periodStart);
        var pEndDate = DateOnly.FromDateTime(periodEnd);

        foreach (var group in employeeGroups)
        {
            var empId = group.Key;
            decimal gross = 0;
            decimal deduction = 0;
            var breakdown = new List<object>();
            var seenComponentIds = new HashSet<Guid>();

            foreach (var comp in group)
            {
                var compId = (Guid)comp["SalaryComponentId"]!;
                if (!seenComponentIds.Add(compId))
                    throw new OperationProblem(409, "يوجد أكثر من قيمة لنفس بند الراتب خلال فترة المسير؛ حدّد فترة سريان واحدة غير متداخلة.");

                var compCurr = ((string)comp["CurrencyCode"]!).Trim();
                if (!string.Equals(compCurr, currencyCode, StringComparison.OrdinalIgnoreCase))
                    throw new OperationProblem(409, $"تعارض في عملة بند الراتب ({compCurr}) مع عملة مسير الرواتب ({currencyCode}). لا يُسمح بخلط العملات.");

                var effFrom = comp["EffectiveFrom"] is DateOnly df ? df : DateOnly.FromDateTime((DateTime)comp["EffectiveFrom"]!);
                DateOnly? effTo = comp["EffectiveTo"] is null ? null : comp["EffectiveTo"] is DateOnly dt ? dt : DateOnly.FromDateTime((DateTime)comp["EffectiveTo"]!);
                if (effFrom > pStartDate || (effTo.HasValue && effTo.Value < pEndDate))
                    throw new OperationProblem(409, "يوجد تغير في بنود الراتب داخل فترة المسير؛ لا يُحتسب المبلغ الكامل تلقائياً لفترة جزئية.");

                var type = (string)comp["ComponentType"]!;
                var amt = (decimal)comp["Amount"]!;
                var code = (string)comp["Code"]!;
                var name = (string)comp["Name"]!;

                if (type == "earning")
                    gross += amt;
                else if (type == "deduction")
                    deduction += amt;

                breakdown.Add(new
                {
                    code,
                    name,
                    type,
                    amount = amt
                });
            }

            var net = gross - deduction;
            if (net < 0)
                throw new OperationProblem(409, "إجمالي الاستقطاعات يتجاوز إجمالي الاستحقاقات؛ لا يمكن اعتماد صافي راتب سالب.");

            var lineId = Guid.NewGuid();
            var jsonStr = JsonSerializer.Serialize(breakdown);

            await ExecCommand(
                c, t,
                "INSERT hr.PayrollRunLine (PayrollRunLineId, SchoolId, PayrollRunId, EmployeeId, GrossAmount, DeductionAmount, NetAmount, CurrencyCode, BreakdownJson) " +
                "VALUES (@id, @s, @runId, @emp, @gross, @ded, @net, @curr, @json);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, lineId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@runId", SqlDbType.UniqueIdentifier, runId),
                ("@emp", SqlDbType.UniqueIdentifier, empId),
                ("@gross", SqlDbType.Decimal, gross),
                ("@ded", SqlDbType.Decimal, deduction),
                ("@net", SqlDbType.Decimal, net),
                ("@curr", SqlDbType.Char, currencyCode),
                ("@json", SqlDbType.NVarChar, jsonStr));

            insertedLinesCount++;
        }

        // A run that pays no one is not a payroll: say who is missing salary items instead of saving it.
        var excluded = await UnpaidEmployees(c, t, schoolId, periodStart, periodEnd, ct);
        if (insertedLinesCount == 0)
        {
            if (excluded.Count == 0)
                throw new OperationProblem(409, "لا يوجد موظفون نشطون في المدرسة لاحتساب رواتبهم.");
            var names = string.Join("، ", excluded.Take(5).Select(e => (string)e["employeeName"]!));
            var more = excluded.Count > 5 ? $" و{excluded.Count - 5} آخرين" : "";
            throw new OperationProblem(409, $"لا يوجد موظف له بنود راتب سارية طوال فترة المسير. أضف العقد وبنود الراتب من «عقود الموظفين والبدلات» لـ: {names}{more}.");
        }

        // Update run status to calculated
        await ExecCommand(
            c, t,
            "EXEC hr.MarkPayrollCalculated @SchoolId = @s, @PayrollRunId = @id, @ActorUserId = @actor;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, runId),
            ("@actor", SqlDbType.UniqueIdentifier, a.Id));

        await Audit(c, t, a, schoolId, scope.Org, "payroll.calculated", "hr.PayrollRun", runId, new { linesCount = insertedLinesCount, excludedCount = excluded.Count }, ct);
        await t.CommitAsync(ct);

        return new { id = runId, status = "calculated", linesCount = insertedLinesCount, excluded };
    }

    public async Task<object> SubmitPayroll(AccountSession a, Guid school, Guid runId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "payroll.manage", ct);

        await using var cmd = c.CreateCommand();
        cmd.CommandText = "hr.SubmitPayrollRun";
        cmd.CommandType = CommandType.StoredProcedure;
        cmd.Parameters.Add(new SqlParameter("@SchoolId", SqlDbType.UniqueIdentifier) { Value = schoolId });
        cmd.Parameters.Add(new SqlParameter("@PayrollRunId", SqlDbType.UniqueIdentifier) { Value = runId });
        cmd.Parameters.Add(new SqlParameter("@ActorUserId", SqlDbType.UniqueIdentifier) { Value = a.Id });

        await cmd.ExecuteNonQueryAsync(ct);
        return new { id = runId, status = "submitted" };
    }

    public async Task<object> ApprovePayroll(AccountSession a, Guid school, Guid runId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "payroll.manage", ct);

        await using var cmd = c.CreateCommand();
        cmd.CommandText = "hr.ApprovePayroll";
        cmd.CommandType = CommandType.StoredProcedure;
        cmd.Parameters.Add(new SqlParameter("@SchoolId", SqlDbType.UniqueIdentifier) { Value = schoolId });
        cmd.Parameters.Add(new SqlParameter("@PayrollRunId", SqlDbType.UniqueIdentifier) { Value = runId });
        cmd.Parameters.Add(new SqlParameter("@ActorUserId", SqlDbType.UniqueIdentifier) { Value = a.Id });

        await cmd.ExecuteNonQueryAsync(ct);
        return new { id = runId, status = "approved" };
    }

    public async Task<object> MarkPayrollPaid(AccountSession a, Guid school, Guid runId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "payroll.manage", ct);

        await using var cmd = c.CreateCommand();
        cmd.CommandText = "hr.MarkPayrollPaid";
        cmd.CommandType = CommandType.StoredProcedure;
        cmd.Parameters.Add(new SqlParameter("@SchoolId", SqlDbType.UniqueIdentifier) { Value = schoolId });
        cmd.Parameters.Add(new SqlParameter("@PayrollRunId", SqlDbType.UniqueIdentifier) { Value = runId });
        cmd.Parameters.Add(new SqlParameter("@ActorUserId", SqlDbType.UniqueIdentifier) { Value = a.Id });

        await cmd.ExecuteNonQueryAsync(ct);
        return new { id = runId, status = "paid" };
    }

    public async Task<object> CancelPayroll(AccountSession a, Guid school, Guid runId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "payroll.manage", ct);

        await using var cmd = c.CreateCommand();
        cmd.CommandText = "hr.CancelPayrollRun";
        cmd.CommandType = CommandType.StoredProcedure;
        cmd.Parameters.Add(new SqlParameter("@SchoolId", SqlDbType.UniqueIdentifier) { Value = schoolId });
        cmd.Parameters.Add(new SqlParameter("@PayrollRunId", SqlDbType.UniqueIdentifier) { Value = runId });
        cmd.Parameters.Add(new SqlParameter("@ActorUserId", SqlDbType.UniqueIdentifier) { Value = a.Id });

        await cmd.ExecuteNonQueryAsync(ct);
        return new { id = runId, status = "cancelled" };
    }

    // =========================================================================
    // 4. Employee Self-Service Payslips (كشوفات راتب الموظف الشخصية)
    // =========================================================================

    public async Task<object> GetMyEmployment(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId=School(a,school);
        await using var c=accounts.Connect(); await c.OpenAsync(ct);
        var scope=await Scope(c,null,a,schoolId,"employee.self.read",ct);
        var employee=await Employee(c,null,a,schoolId,ct);
        var ps=new (string,SqlDbType,object?)[]{("@s",SqlDbType.UniqueIdentifier,schoolId),("@emp",SqlDbType.UniqueIdentifier,employee),("@today",SqlDbType.Date,scope.Today.ToDateTime(TimeOnly.MinValue))};
        var contracts=await QueryRows(c,null,"SELECT ec.EmploymentContractId AS id,ec.ContractNumber AS contractNumber,ec.ContractType AS contractType,ec.StartDate AS startDate,ec.EndDate AS endDate,ec.Status AS status,f.FileObjectId AS documentFileId,f.OriginalName AS documentName FROM hr.EmploymentContract ec LEFT JOIN core.FileObject f ON f.SchoolId=ec.SchoolId AND f.FileObjectId=ec.DocumentFileObjectId AND f.Status='active' WHERE ec.SchoolId=@s AND ec.EmployeeId=@emp AND ec.Status<>'draft' ORDER BY CASE WHEN ec.Status='active' AND ec.StartDate<=@today AND(ec.EndDate IS NULL OR ec.EndDate>=@today) THEN 0 WHEN ec.Status='active' AND ec.StartDate>@today THEN 1 ELSE 2 END,ec.StartDate DESC,ec.EmploymentContractId;",ct,ps);
        var salary=await QueryRows(c,null,"SELECT es.EmployeeSalaryComponentId AS id,sc.Name AS name,sc.ComponentType AS type,es.Amount AS amount,es.CurrencyCode AS currencyCode,es.EffectiveFrom AS effectiveFrom,es.EffectiveTo AS effectiveTo FROM hr.EmployeeSalaryComponent es JOIN hr.SalaryComponent sc ON sc.SchoolId=es.SchoolId AND sc.SalaryComponentId=es.SalaryComponentId WHERE es.SchoolId=@s AND es.EmployeeId=@emp AND es.EffectiveFrom<=@today AND(es.EffectiveTo IS NULL OR es.EffectiveTo>=@today) ORDER BY sc.ComponentType,sc.Name,es.EmployeeSalaryComponentId;",ct,ps);
        return new { today=scope.Today, contracts, salaryComponents=salary };
    }

    public async Task<object> GetMyPayslips(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "employee.self.read", ct);

        var empId = await Employee(c, null, a, schoolId, ct);

        var rows = await QueryRows(
            c, null,
            "SELECT prl.PayrollRunLineId AS id, pr.PeriodStart AS periodStart, pr.PeriodEnd AS periodEnd, " +
            "pr.RunNo AS runNo, pr.Status AS runStatus, prl.GrossAmount AS grossAmount, " +
            "prl.DeductionAmount AS deductionAmount, prl.NetAmount AS netAmount, " +
            "prl.CurrencyCode AS currencyCode, prl.BreakdownJson AS breakdownJson " +
            "FROM hr.PayrollRunLine prl " +
            "JOIN hr.PayrollRun pr ON pr.SchoolId = prl.SchoolId AND pr.PayrollRunId = prl.PayrollRunId " +
            "WHERE prl.SchoolId = @s AND prl.EmployeeId = @emp AND pr.Status IN ('approved', 'paid') " +
            "ORDER BY pr.PeriodStart DESC,pr.PeriodEnd DESC,pr.RunNo DESC,prl.PayrollRunLineId;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@emp", SqlDbType.UniqueIdentifier, empId));

        return new { records = rows };
    }
}
