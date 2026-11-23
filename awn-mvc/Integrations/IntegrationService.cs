using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using awn_mvc.Files;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.Integrations;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RequestExportInput(
    [Required, StringLength(80)] string EntityType,
    [Required, StringLength(30)] string FormatCode
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PreviewImportInput(
    [Required, StringLength(60)] string SourceSystem,
    [Required, StringLength(80)] string EntityType,
    [Required, StringLength(255)] string FileName,
    [Required, StringLength(2 * 1024 * 1024)] string Content
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CommitImportInput(
    string? Revision
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SendNotificationInput(
    [Required] Guid RecipientUserId,
    [Required, StringLength(200)] string Title,
    [Required, StringLength(2000)] string Body
);

public sealed class IntegrationService(SqlAccountStore accounts, PrivateFileService privateFiles)
{
    private static Guid School(AccountSession a, Guid? requested) => OperationalSchool(a, requested);
    private const string StudentEntities = "('students','openemis_students')";
    private const string EmployeeEntities = "('employees','staff','openemis_staff')";
    private static string VisibleEntities(string alias) =>
        $"((@studentsRead=1 AND {alias}.EntityType IN {StudentEntities}) OR (@employeesRead=1 AND {alias}.EntityType IN {EmployeeEntities}))";

    private static async Task<(bool Students, bool Employees)> ReadAccess(SqlConnection c, SqlTransaction? t, AccountSession a, CancellationToken ct) =>
        (await SqlPermissionGate.AllowsAsync(c, t, a, "profiles.students.read", ct),
         await SqlPermissionGate.AllowsAsync(c, t, a, "profiles.employees.read", ct));

    private static async Task RequireEntity(SqlConnection c, SqlTransaction? t, AccountSession a, string entity, bool manage, CancellationToken ct)
    {
        var kind = entity is "students" or "openemis_students" ? "students" :
            entity is "employees" or "staff" or "openemis_staff" ? "employees" : null;
        if (kind is null) throw new OperationProblem(400, "نوع البيانات غير مدعوم.");
        if (!await SqlPermissionGate.AllowsAsync(c, t, a, $"profiles.{kind}.{(manage ? "manage" : "read")}", ct))
            throw new OperationProblem(403, "لا تملك صلاحية الوصول إلى بيانات هذا القسم.");
    }

    public async Task<object> GetCapabilities(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "integrations.read", ct);
        var access = await ReadAccess(c, null, a, ct);
        var imports = await SqlPermissionGate.AllowsAsync(c, null, a, "imports.manage", ct);
        var entities = new List<object>();
        if (access.Students) entities.Add(new { code = "students", label = "بيانات الطلاب", canImport = imports && await SqlPermissionGate.AllowsAsync(c, null, a, "profiles.students.manage", ct) });
        if (access.Employees) entities.Add(new { code = "employees", label = "بيانات الموظفين", canImport = imports && await SqlPermissionGate.AllowsAsync(c, null, a, "profiles.employees.manage", ct) });
        return new { entities };
    }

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
    // 1. OpenEMIS & System Export Jobs (تصدير البيانات وتكامل أوبن إيميس)
    // =========================================================================

    public async Task<object> GetExportJobs(
        AccountSession a,
        Guid school,
        string? entityType,
        string? cursor = null,
        int offset = 0,
        int limit = 50,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        offset = Math.Max(0, offset);
        limit = Math.Clamp(limit, 1, 100);
        var page = Keyset.Parse($"integrations.exports|{schoolId}|{a.Id}|{entityType?.Trim()}", cursor, offset, limit,
            new KeyColumn("ej.CreatedAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("ej.ExportJobId", SqlDbType.UniqueIdentifier, true));
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "integrations.read", ct);

        var access = await ReadAccess(c, null, a, ct);
        var where = "WHERE ej.SchoolId = @s AND " + VisibleEntities("ej") + " ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@lim", SqlDbType.Int, page.Fetch),
            ("@off", SqlDbType.Int, offset),
            ("@studentsRead", SqlDbType.Bit, access.Students),
            ("@employeesRead", SqlDbType.Bit, access.Employees)
        };

        if (!string.IsNullOrWhiteSpace(entityType))
        {
            where += "AND ej.EntityType = @et ";
            ps.Add(("@et", SqlDbType.VarChar, entityType.Trim()));
        }

        var sql =
            "SELECT ej.ExportJobId AS id, ej.EntityType AS entityType, ej.FormatCode AS formatCode, " +
            "ej.Status AS status, ej.CreatedAtUtc AS createdAt, " +
            "COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(p.GivenName, N' ', p.FamilyName))), N''), u.Username) AS requestedByName, " +
            "ej.FileObjectId AS fileObjectId" + page.Select + " " +
            "FROM operations.ExportJob ej " +
            "JOIN security.UserAccount u ON u.UserId = ej.RequestedByUserId " +
            "LEFT JOIN people.Person p ON p.PersonId = u.PersonId " +
            where + page.Where +
            page.OrderBy +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            (page.HasCursor ? "" : "SELECT COUNT(*) AS total FROM operations.ExportJob ej " + where + ";");

        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (n, t, v) in ps.Concat(page.Parameters))
            cmd.Parameters.Add(new SqlParameter(n, t) { Value = v ?? DBNull.Value });

        await using var r = await cmd.ExecuteReaderAsync(ct);
        var records = new List<Dictionary<string, object?>>();
        while (await r.ReadAsync(ct))
        {
            records.Add(new Dictionary<string, object?>
            {
                ["id"] = r.GetGuid(0),
                ["entityType"] = r.GetString(1),
                ["formatCode"] = r.GetString(2),
                ["status"] = r.GetString(3),
                ["createdAt"] = DateTime.SpecifyKind(r.GetDateTime(4), DateTimeKind.Utc),
                ["requestedByName"] = r.GetString(5),
                ["fileObjectId"] = r.IsDBNull(6) ? null : r.GetGuid(6),
                ["__k0"] = r.GetDateTime(7),
                ["__k1"] = r.GetGuid(8)
            });
        }

        int? total = null;
        if (!page.HasCursor && await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        var (pageRecords, nextCursor) = page.Page(records);
        return new { records = pageRecords, total, offset, limit, nextCursor };
    }

    private static string EscapeCsv(object? value)
    {
        if (value is null) return "";
        var s = value switch
        {
            DateOnly d => d.ToString("yyyy-MM-dd"),
            DateTime dt => dt.ToString("yyyy-MM-ddTHH:mm:ssZ"),
            _ => value.ToString() ?? ""
        };
        if (s.Contains('"') || s.Contains(',') || s.Contains('\n') || s.Contains('\r'))
            return "\"" + s.Replace("\"", "\"\"") + "\"";
        return s;
    }

    private static string BuildCsv(string[] headers, List<Dictionary<string, object?>> rows)
    {
        var sb = new StringBuilder();
        sb.AppendLine(string.Join(",", headers));
        foreach (var row in rows)
        {
            sb.AppendLine(string.Join(",", headers.Select(h => EscapeCsv(row.GetValueOrDefault(h)))));
        }
        return sb.ToString();
    }

    public async Task<object> RequestExportJob(AccountSession a, Guid school, RequestExportInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.EntityType, 80, "نوع البيانات المصدرة");
        Text(x.FormatCode, 30, "صيغة الملف");

        var entityType = x.EntityType.Trim().ToLowerInvariant();
        var formatCode = x.FormatCode.Trim().ToLowerInvariant();

        if (formatCode is not ("json" or "csv"))
            throw new OperationProblem(400, "صيغة التصدير غير مدعومة. اختر json أو csv.");

        if (entityType is not ("students" or "openemis_students" or "staff" or "employees" or "openemis_staff"))
            throw new OperationProblem(400, "نوع الكيان المطلوب تصديره غير مدعوم.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "integrations.read", ct);
        await RequireEntity(c, t, a, entityType, false, ct);

        var jobId = Guid.NewGuid();
        var now = DateTime.UtcNow;

        List<Dictionary<string, object?>> rows;
        string[] headers;

        if (entityType is "students" or "openemis_students")
        {
            headers = ["studentNumber", "firstName", "lastName", "birthDate", "email", "phone"];
            rows = await QueryRows(
                c, t,
                "SELECT sp.StudentNumber AS studentNumber, p.GivenName AS firstName, p.FamilyName AS lastName, " +
                "p.DateOfBirth AS birthDate, p.PrimaryEmail AS email, p.PrimaryPhone AS phone " +
                "FROM people.StudentProfile sp " +
                "JOIN people.Person p ON p.PersonId = sp.PersonId " +
                "WHERE sp.SchoolId = @s " +
                "ORDER BY sp.StudentNumber;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId));
        }
        else
        {
            headers = ["employeeCode", "firstName", "lastName", "status", "hireDate", "terminationDate"];
            rows = await QueryRows(
                c, t,
                "SELECT emp.EmployeeNumber AS employeeCode, p.GivenName AS firstName, p.FamilyName AS lastName, " +
                "emp.EmploymentStatus AS status, emp.HireDate AS hireDate, emp.TerminationDate AS terminationDate " +
                "FROM people.EmployeeProfile emp " +
                "JOIN people.Person p ON p.PersonId = emp.PersonId " +
                "WHERE emp.SchoolId = @s " +
                "ORDER BY emp.EmployeeNumber;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId));
        }

        var rawData = formatCode == "csv"
            ? BuildCsv(headers, rows)
            : JsonSerializer.Serialize(rows);
        var contentType = formatCode == "csv" ? "text/csv" : "application/json";

        var fileId = Guid.NewGuid();
        var bytes = Encoding.UTF8.GetBytes(rawData);
        var hash = SHA256.HashData(bytes);

        var storageKey = $"{schoolId:N}/{fileId:N}";
        var origName = $"{entityType}_{now:yyyyMMddHHmmss}.{formatCode}";
        var physicalPath = privateFiles.ResolvePhysicalPath(c, storageKey);
        Directory.CreateDirectory(Path.GetDirectoryName(physicalPath)!);

        var written = false;
        var committed = false;
        try
        {
            await using (var output = new FileStream(physicalPath, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true))
            {
                written = true;
                await output.WriteAsync(bytes, ct);
            }

            await ExecCommand(
                c, t,
                "INSERT core.FileObject (FileObjectId, SchoolId, StorageKey, OriginalName, ContentType, SizeBytes, Sha256, Classification, UploadedByUserId, CreatedAtUtc, Status) " +
                "VALUES (@id, @s, @k, @orig, @ct, @size, @hash, 'internal', @u, @now, 'active');",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, fileId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@k", SqlDbType.NVarChar, storageKey),
                ("@orig", SqlDbType.NVarChar, origName),
                ("@ct", SqlDbType.VarChar, contentType),
                ("@size", SqlDbType.BigInt, (long)bytes.Length),
                ("@hash", SqlDbType.Binary, hash),
                ("@u", SqlDbType.UniqueIdentifier, a.Id),
                ("@now", SqlDbType.DateTime2, now));

            await ExecCommand(
                c, t,
                "INSERT operations.ExportJob (ExportJobId, SchoolId, EntityType, FormatCode, FileObjectId, RequestedByUserId, CreatedAtUtc, Status) " +
                "VALUES (@id, @s, @et, @fmt, @fid, @u, @now, 'completed');",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, jobId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@et", SqlDbType.VarChar, entityType),
                ("@fmt", SqlDbType.VarChar, formatCode),
                ("@fid", SqlDbType.UniqueIdentifier, fileId),
                ("@u", SqlDbType.UniqueIdentifier, a.Id),
                ("@now", SqlDbType.DateTime2, now));

            await Audit(c, t, a, schoolId, scope.Org, "integrations.export.requested", "operations.ExportJob", jobId, new { entityType, formatCode, fileId }, ct);
            await t.CommitAsync(ct);
            committed = true;

            return new
            {
                id = jobId,
                fileObjectId = fileId,
                status = "completed",
                createdAt = now
            };
        }
        finally
        {
            if (written && !committed)
            {
                try { File.Delete(physicalPath); } catch (IOException) { }
            }
        }
    }

    // =========================================================================
    // 2. Data Imports & Row Error Tracking (حزم الاستيراد والتحقق من الأخطاء)
    // =========================================================================

    public async Task<object> GetImportJobs(
        AccountSession a,
        Guid school,
        string? cursor = null,
        int offset = 0,
        int limit = 50,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        offset = Math.Max(0, offset);
        limit = Math.Clamp(limit, 1, 100);
        var page = Keyset.Parse($"integrations.imports|{schoolId}|{a.Id}", cursor, offset, limit,
            new KeyColumn("ij.CreatedAtUtc", SqlDbType.DateTime2, true),
            new KeyColumn("ij.ImportJobId", SqlDbType.UniqueIdentifier, true));
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "integrations.read", ct);
        var access = await ReadAccess(c, null, a, ct);

        var sql =
            "SELECT ij.ImportJobId AS id, ij.SourceSystem AS sourceSystem, ij.EntityType AS entityType, " +
            "ij.FileName AS fileName, ij.Status AS status, ij.TotalRows AS totalRows, " +
            "ij.ImportedRows AS importedRows, ij.RejectedRows AS rejectedRows, " +
            "ij.CreatedAtUtc AS createdAt, ij.CompletedAtUtc AS completedAt, " +
            "COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(p.GivenName, N' ', p.FamilyName))), N''), u.Username) AS createdByName, " +
            "ij.RowVersion AS revision" + page.Select + " " +
            "FROM operations.ImportJob ij " +
            "JOIN security.UserAccount u ON u.UserId = ij.CreatedByUserId " +
            "LEFT JOIN people.Person p ON p.PersonId = u.PersonId " +
            "WHERE ij.SchoolId = @s AND " + VisibleEntities("ij") + page.Where +
            page.OrderBy +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            (page.HasCursor ? "" : "SELECT COUNT(*) AS total FROM operations.ImportJob ij WHERE ij.SchoolId = @s AND " + VisibleEntities("ij") + ";");

        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        cmd.Parameters.Add(new SqlParameter("@s", SqlDbType.UniqueIdentifier) { Value = schoolId });
        cmd.Parameters.Add(new SqlParameter("@studentsRead", SqlDbType.Bit) { Value = access.Students });
        cmd.Parameters.Add(new SqlParameter("@employeesRead", SqlDbType.Bit) { Value = access.Employees });
        cmd.Parameters.Add(new SqlParameter("@lim", SqlDbType.Int) { Value = page.Fetch });
        cmd.Parameters.Add(new SqlParameter("@off", SqlDbType.Int) { Value = offset });
        foreach (var (n, t, v) in page.Parameters)
            cmd.Parameters.Add(new SqlParameter(n, t) { Value = v });

        await using var r = await cmd.ExecuteReaderAsync(ct);
        var records = new List<Dictionary<string, object?>>();
        while (await r.ReadAsync(ct))
        {
            records.Add(new Dictionary<string, object?>
            {
                ["id"] = r.GetGuid(0),
                ["sourceSystem"] = r.GetString(1),
                ["entityType"] = r.GetString(2),
                ["fileName"] = r.GetString(3),
                ["status"] = r.GetString(4),
                ["totalRows"] = r.GetInt32(5),
                ["importedRows"] = r.GetInt32(6),
                ["rejectedRows"] = r.GetInt32(7),
                ["createdAt"] = DateTime.SpecifyKind(r.GetDateTime(8), DateTimeKind.Utc),
                ["completedAt"] = r.IsDBNull(9) ? null : DateTime.SpecifyKind(r.GetDateTime(9), DateTimeKind.Utc),
                ["createdByName"] = r.GetString(10),
                ["revision"] = Convert.ToBase64String((byte[])r.GetValue(11)),
                ["__k0"] = r.GetDateTime(12),
                ["__k1"] = r.GetGuid(13)
            });
        }

        int? total = null;
        if (!page.HasCursor && await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        var (pageRecords, nextCursor) = page.Page(records);
        return new { records = pageRecords, total, offset, limit, nextCursor };
    }

    public async Task<object> GetImportErrors(AccountSession a, Guid school, Guid importJobId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, "integrations.read", ct);
        var access = await ReadAccess(c, null, a, ct);

        var rows = await QueryRows(
            c, null,
            "SELECT re.ImportRowErrorId AS id, re.RowNumber AS rowNumber, re.FieldName AS fieldName, " +
            "re.ErrorCode AS errorCode, re.SafeMessage AS safeMessage " +
            "FROM operations.ImportRowError re " +
            "JOIN operations.ImportJob ij ON ij.ImportJobId = re.ImportJobId " +
            "WHERE ij.SchoolId = @s AND re.ImportJobId = @job AND " + VisibleEntities("ij") + " " +
            "ORDER BY re.RowNumber;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@job", SqlDbType.UniqueIdentifier, importJobId),
            ("@studentsRead", SqlDbType.Bit, access.Students),
            ("@employeesRead", SqlDbType.Bit, access.Employees));

        return new { errors = rows };
    }

    private sealed record StagedImportRecord(
        int RowNumber,
        string Code,
        string GivenName,
        string FamilyName,
        string? DateStr,
        string? Email,
        string? Phone,
        string? Status,
        string? TerminationDate = null
    );

    private static List<Dictionary<string, string>> ParseImportPayload(string content)
    {
        try { return ImportPayloadParser.Parse(content); }
        catch (FormatException e) { throw new OperationProblem(400, e.Message); }
    }

    private static string GetField(Dictionary<string, string> row, params string[] keys)
    {
        foreach (var k in keys)
        {
            if (row.TryGetValue(k, out var v) && !string.IsNullOrWhiteSpace(v))
                return v.Trim();
        }
        return "";
    }

    public async Task<object> PreviewImport(AccountSession a, Guid school, PreviewImportInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.SourceSystem, 60, "النظام المصدر");
        Text(x.EntityType, 80, "نوع البيانات المستوردة");
        Text(x.FileName, 255, "اسم الملف");

        var sourceSystem = x.SourceSystem.Trim().ToLowerInvariant();
        var entityType = x.EntityType.Trim().ToLowerInvariant();
        if (entityType is "openemis_students") entityType = "students";
        if (entityType is "staff" or "openemis_staff") entityType = "employees";

        if (entityType is not ("students" or "employees"))
            throw new OperationProblem(400, "نوع البيانات المستوردة غير مدعوم. اختر students أو employees.");

        var rawRows = ParseImportPayload(x.Content);
        if (rawRows.Count == 0)
            throw new OperationProblem(400, "لا توجد صفوف بيانات في ملف الاستيراد.");
        if (rawRows.Count > 500)
            throw new OperationProblem(400, "الحد الأقصى لصفوف الدفعة الواحدة هو 500 صف.");

        var fileBytes = Encoding.UTF8.GetBytes(x.Content);
        var fileHash = SHA256.HashData(fileBytes);

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "imports.manage", ct);
        await RequireEntity(c, t, a, entityType, true, ct);

        var existingCodes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (entityType == "students")
        {
            var existingRows = await QueryRows(
                c, t,
                "SELECT StudentNumber AS code FROM people.StudentProfile WHERE SchoolId = @s;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId));
            foreach (var r in existingRows)
            {
                if (r["code"] is string s) existingCodes.Add(s);
            }
        }
        else
        {
            var existingRows = await QueryRows(
                c, t,
                "SELECT EmployeeNumber AS code FROM people.EmployeeProfile WHERE SchoolId = @s;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId));
            foreach (var r in existingRows)
            {
                if (r["code"] is string s) existingCodes.Add(s);
            }
        }

        var seenInFile = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var validRecords = new List<StagedImportRecord>();
        var errorRecords = new List<(int RowNumber, string FieldName, string ErrorCode, string SafeMessage)>();

        for (var idx = 0; idx < rawRows.Count; idx++)
        {
            var rowNum = idx + 1;
            var r = rawRows[idx];
            var code = entityType == "students"
                ? GetField(r, "studentNumber", "nationalId", "code")
                : GetField(r, "employeeNumber", "employeeCode", "code");
            var givenName = GetField(r, "givenName", "firstName");
            var familyName = GetField(r, "familyName", "lastName");
            var dateStr = entityType == "students"
                ? GetField(r, "dateOfBirth", "birthDate")
                : GetField(r, "hireDate");
            var email = GetField(r, "email", "primaryEmail");
            var phone = GetField(r, "phone", "primaryPhone");
            var status = GetField(r, "status", "employmentStatus");
            if (string.IsNullOrWhiteSpace(status)) status = "active";

            var codeField = entityType == "students" ? "studentNumber" : "employeeNumber";

            if (string.IsNullOrWhiteSpace(code))
            {
                errorRecords.Add((rowNum, codeField, "REQUIRED_FIELD_MISSING", "الرقم التعريفي للطالب/الموظف إلزامي ولا يمكن تركه فارغاً."));
                continue;
            }
            if (code.Length > 50)
            {
                errorRecords.Add((rowNum, codeField, "VALUE_TOO_LONG", "الرقم التعريفي يتجاوز الحد الأقصى المسموح به (50 محرفاً)."));
                continue;
            }
            if (!seenInFile.Add(code))
            {
                errorRecords.Add((rowNum, codeField, "DUPLICATE_IN_FILE", $"الرقم التعريفي '{code}' مكرر داخل نفس ملف الاستيراد."));
                continue;
            }
            if (existingCodes.Contains(code))
            {
                errorRecords.Add((rowNum, codeField, "ALREADY_EXISTS", $"الرقم التعريفي '{code}' مسجل مسبقاً في بيانات المدرسة."));
                continue;
            }
            if (string.IsNullOrWhiteSpace(givenName))
            {
                errorRecords.Add((rowNum, "givenName", "REQUIRED_FIELD_MISSING", "الاسم الأول إلزامي ولا يمكن تركه فارغاً."));
                continue;
            }
            if (string.IsNullOrWhiteSpace(familyName))
            {
                errorRecords.Add((rowNum, "familyName", "REQUIRED_FIELD_MISSING", "اسم العائلة إلزامي ولا يمكن تركه فارغاً."));
                continue;
            }

            if (givenName.Length > 100 || familyName.Length > 100 || email.Length > 254 || phone.Length > 40)
            {
                errorRecords.Add((rowNum, "profile", "VALUE_TOO_LONG", "تحقق من طول الاسم (100) والبريد (254) والهاتف (40) قبل الاستيراد."));
                continue;
            }
            if (entityType == "students" && status is not ("active" or "inactive" or "withdrawn" or "graduated" or "archived"))
            {
                errorRecords.Add((rowNum, "status", "INVALID_STATUS", "حالة الطالب غير صالحة."));
                continue;
            }

            if (!string.IsNullOrWhiteSpace(dateStr))
            {
                if (!DateOnly.TryParseExact(dateStr, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var parsedDate))
                {
                    errorRecords.Add((rowNum, entityType == "students" ? "dateOfBirth" : "hireDate", "INVALID_DATE", "صيغة التاريخ غير صالحة (استخدم YYYY-MM-DD)."));
                    continue;
                }
                if (entityType == "students" && parsedDate > scope.Today)
                {
                    errorRecords.Add((rowNum, "dateOfBirth", "FUTURE_BIRTH_DATE", "تاريخ الميلاد لا يمكن أن يكون في المستقبل."));
                    continue;
                }
            }

            if (!string.IsNullOrWhiteSpace(email) && (email.Contains(' ') || !email.Contains('@')))
            {
                errorRecords.Add((rowNum, "email", "INVALID_EMAIL", "صيغة البريد الإلكتروني غير صالحة."));
                continue;
            }

            if (entityType == "employees" && status is not ("active" or "on_leave" or "terminated" or "archived"))
            {
                errorRecords.Add((rowNum, "status", "INVALID_STATUS", "حالة الموظف غير صالحة."));
                continue;
            }

            var endDate = entityType == "employees" ? GetField(r, "terminationDate") : "";
            if (entityType == "employees")
            {
                var validEnd = DateOnly.TryParseExact(endDate, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var ended);
                var validHire = DateOnly.TryParseExact(dateStr, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var hired);
                if ((endDate.Length > 0 && (!validEnd || !validHire || ended < hired)) ||
                    (status == "terminated" && !validEnd) ||
                    (status is "active" or "on_leave" && endDate.Length > 0))
                {
                    errorRecords.Add((rowNum, "terminationDate", "INVALID_EMPLOYMENT_DATES", "إنهاء الخدمة يحتاج تاريخ انتهاء صالحًا لا يسبق التعيين؛ الحالة الفعالة لا تقبل تاريخ انتهاء."));
                    continue;
                }
            }

            validRecords.Add(new StagedImportRecord(
                rowNum,
                code,
                givenName,
                familyName,
                string.IsNullOrWhiteSpace(dateStr) ? null : dateStr,
                string.IsNullOrWhiteSpace(email) ? null : email,
                string.IsNullOrWhiteSpace(phone) ? null : phone,
                status,
                string.IsNullOrEmpty(endDate) ? null : endDate));
        }

        var jobId = Guid.NewGuid();
        var now = DateTime.UtcNow;
        var totalRows = rawRows.Count;
        var rejectedRows = errorRecords.Count;
        var jobStatus = validRecords.Count > 0 ? "ready" : "failed";

        var storageKey = $"{schoolId:N}/import_{jobId:N}";
        var physicalPath = privateFiles.ResolvePhysicalPath(c, storageKey);
        Directory.CreateDirectory(Path.GetDirectoryName(physicalPath)!);
        var stagedBytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(validRecords));

        var written = false;
        var committed = false;
        try
        {
            await using (var output = new FileStream(physicalPath, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true))
            {
                written = true;
                await output.WriteAsync(stagedBytes, ct);
            }

            await ExecCommand(
                c, t,
                "INSERT operations.ImportJob (ImportJobId, SchoolId, SourceSystem, EntityType, FileName, FileHash, Status, TotalRows, ImportedRows, RejectedRows, CreatedByUserId, CreatedAtUtc, CompletedAtUtc) " +
                "VALUES (@id, @s, @src, @et, @fn, @hash, @st, @tot, 0, @rej, @u, @now, @comp);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, jobId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@src", SqlDbType.NVarChar, sourceSystem),
                ("@et", SqlDbType.NVarChar, entityType),
                ("@fn", SqlDbType.NVarChar, x.FileName.Trim()),
                ("@hash", SqlDbType.Binary, fileHash),
                ("@st", SqlDbType.VarChar, jobStatus),
                ("@tot", SqlDbType.Int, totalRows),
                ("@rej", SqlDbType.Int, rejectedRows),
                ("@u", SqlDbType.UniqueIdentifier, a.Id),
                ("@now", SqlDbType.DateTime2, now),
                ("@comp", SqlDbType.DateTime2, jobStatus == "failed" ? (object)now : DBNull.Value));

            foreach (var err in errorRecords)
            {
                await ExecCommand(
                    c, t,
                    "INSERT operations.ImportRowError (SchoolId, ImportJobId, RowNumber, FieldName, ErrorCode, SafeMessage) " +
                    "VALUES (@s, @job, @row, @fld, @code, @msg);",
                    ct,
                    ("@s", SqlDbType.UniqueIdentifier, schoolId),
                    ("@job", SqlDbType.UniqueIdentifier, jobId),
                    ("@row", SqlDbType.Int, err.RowNumber),
                    ("@fld", SqlDbType.NVarChar, err.FieldName),
                    ("@code", SqlDbType.VarChar, err.ErrorCode),
                    ("@msg", SqlDbType.NVarChar, err.SafeMessage));
            }

            var revRow = await QueryRows(
                c, t,
                "SELECT RowVersion AS revision FROM operations.ImportJob WHERE SchoolId = @s AND ImportJobId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, jobId));

            await Audit(c, t, a, schoolId, scope.Org, "integrations.import.previewed", "operations.ImportJob", jobId, new { sourceSystem, entityType, totalRows, validCount = validRecords.Count, rejectedRows, status = jobStatus }, ct);
            await t.CommitAsync(ct);
            committed = true;

            return new
            {
                id = jobId,
                sourceSystem,
                entityType,
                fileName = x.FileName.Trim(),
                status = jobStatus,
                totalRows,
                validRowsCount = validRecords.Count,
                importedRows = 0,
                rejectedRows,
                errors = errorRecords.Select(e => new
                {
                    rowNumber = e.RowNumber,
                    fieldName = e.FieldName,
                    errorCode = e.ErrorCode,
                    safeMessage = e.SafeMessage
                }).ToList(),
                revision = revRow.Count > 0 ? revRow[0]["revision"] : null
            };
        }
        finally
        {
            if (written && !committed)
            {
                try { File.Delete(physicalPath); } catch (IOException) { }
            }
        }
    }

    public async Task<object> CommitImport(AccountSession a, Guid school, Guid importJobId, CommitImportInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "imports.manage", ct);

        var jobRows = await QueryRows(
            c, t,
            "SELECT ImportJobId AS id, EntityType AS entityType, Status AS status, TotalRows AS totalRows, RejectedRows AS rejectedRows, RowVersion AS revision " +
            "FROM operations.ImportJob WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND ImportJobId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, importJobId));

        if (jobRows.Count == 0)
            throw new OperationProblem(404, "حزمة الاستيراد غير موجودة.");

        var job = jobRows[0];
        var entityType = ((string)job["entityType"]!).Trim().ToLowerInvariant();
        await RequireEntity(c, t, a, entityType, true, ct);
        Revision((string?)job["revision"], x.Revision);

        var currentStatus = (string)job["status"]!;
        if (currentStatus != "ready")
            throw new OperationProblem(409, "لا يمكن اعتماد حزمة الاستيراد إلا إذا كانت في حالة جاهزة للاعتماد (ready).");

        var totalRows = (int)job["totalRows"]!;
        var rejectedRows = (int)job["rejectedRows"]!;

        var storageKey = $"{schoolId:N}/import_{importJobId:N}";
        var physicalPath = privateFiles.ResolvePhysicalPath(c, storageKey);
        if (!File.Exists(physicalPath))
            throw new OperationProblem(409, "ملف البيانات المرحلي لحزمة الاستيراد غير متوفر.");

        var stagedJson = await File.ReadAllTextAsync(physicalPath, Encoding.UTF8, ct);
        var stagedRecords = JsonSerializer.Deserialize<List<StagedImportRecord>>(stagedJson) ?? [];

        var importedRows = 0;
        foreach (var rec in stagedRecords)
        {
            if (entityType is "students" or "openemis_students")
            {
                var dup = await QueryRows(
                    c, t,
                    "SELECT 1 FROM people.StudentProfile WHERE SchoolId = @s AND StudentNumber = @code;",
                    ct,
                    ("@s", SqlDbType.UniqueIdentifier, schoolId),
                    ("@code", SqlDbType.NVarChar, rec.Code));
                if (dup.Count > 0)
                {
                    rejectedRows++;
                    await ExecCommand(
                        c, t,
                        "INSERT operations.ImportRowError (SchoolId, ImportJobId, RowNumber, FieldName, ErrorCode, SafeMessage) " +
                        "VALUES (@s, @job, @row, 'studentNumber', 'ALREADY_EXISTS', @msg);",
                        ct,
                        ("@s", SqlDbType.UniqueIdentifier, schoolId),
                        ("@job", SqlDbType.UniqueIdentifier, importJobId),
                        ("@row", SqlDbType.Int, rec.RowNumber),
                        ("@msg", SqlDbType.NVarChar, $"الرقم التعريفي '{rec.Code}' تم تسجيله متزامناً قبل الاعتماد."));
                    continue;
                }

                var personId = Guid.NewGuid();
                var studentId = Guid.NewGuid();
                object dobVal = !string.IsNullOrWhiteSpace(rec.DateStr) && DateOnly.TryParse(rec.DateStr, out var dob)
                    ? dob.ToDateTime(TimeOnly.MinValue)
                    : DBNull.Value;

                await ExecCommand(
                    c, t,
                    "INSERT people.Person (PersonId, GivenName, FamilyName, DateOfBirth, PrimaryEmail, PrimaryPhone) " +
                    "VALUES (@pid, @gn, @fn, @dob, @em, @ph); " +
                    "INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber, Status) " +
                    "VALUES (@sid, @s, @pid, @code, @studentStatus);",
                    ct,
                    ("@pid", SqlDbType.UniqueIdentifier, personId),
                    ("@sid", SqlDbType.UniqueIdentifier, studentId),
                    ("@s", SqlDbType.UniqueIdentifier, schoolId),
                    ("@gn", SqlDbType.NVarChar, rec.GivenName),
                    ("@fn", SqlDbType.NVarChar, rec.FamilyName),
                    ("@dob", SqlDbType.Date, dobVal),
                    ("@em", SqlDbType.NVarChar, (object?)rec.Email ?? DBNull.Value),
                    ("@ph", SqlDbType.NVarChar, (object?)rec.Phone ?? DBNull.Value),
                    ("@code", SqlDbType.NVarChar, rec.Code),
                    ("@studentStatus", SqlDbType.VarChar, rec.Status ?? "active"));
                importedRows++;
            }
            else
            {
                var dup = await QueryRows(
                    c, t,
                    "SELECT 1 FROM people.EmployeeProfile WHERE SchoolId = @s AND EmployeeNumber = @code;",
                    ct,
                    ("@s", SqlDbType.UniqueIdentifier, schoolId),
                    ("@code", SqlDbType.NVarChar, rec.Code));
                if (dup.Count > 0)
                {
                    rejectedRows++;
                    await ExecCommand(
                        c, t,
                        "INSERT operations.ImportRowError (SchoolId, ImportJobId, RowNumber, FieldName, ErrorCode, SafeMessage) " +
                        "VALUES (@s, @job, @row, 'employeeNumber', 'ALREADY_EXISTS', @msg);",
                        ct,
                        ("@s", SqlDbType.UniqueIdentifier, schoolId),
                        ("@job", SqlDbType.UniqueIdentifier, importJobId),
                        ("@row", SqlDbType.Int, rec.RowNumber),
                        ("@msg", SqlDbType.NVarChar, $"الرقم الوظيفي '{rec.Code}' تم تسجيله متزامناً قبل الاعتماد."));
                    continue;
                }

                var personId = Guid.NewGuid();
                var employeeId = Guid.NewGuid();
                object hireVal = !string.IsNullOrWhiteSpace(rec.DateStr) && DateOnly.TryParse(rec.DateStr, out var hd)
                    ? hd.ToDateTime(TimeOnly.MinValue)
                    : DBNull.Value;

                await ExecCommand(
                    c, t,
                    "INSERT people.Person (PersonId, GivenName, FamilyName, PrimaryEmail, PrimaryPhone) " +
                    "VALUES (@pid, @gn, @fn, @em, @ph); " +
                    "INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, EmploymentStatus, HireDate, TerminationDate) " +
                    "VALUES (@eid, @s, @pid, @code, @st, @hd, @end);",
                    ct,
                    ("@pid", SqlDbType.UniqueIdentifier, personId),
                    ("@eid", SqlDbType.UniqueIdentifier, employeeId),
                    ("@s", SqlDbType.UniqueIdentifier, schoolId),
                    ("@gn", SqlDbType.NVarChar, rec.GivenName),
                    ("@fn", SqlDbType.NVarChar, rec.FamilyName),
                    ("@em", SqlDbType.NVarChar, (object?)rec.Email ?? DBNull.Value),
                    ("@ph", SqlDbType.NVarChar, (object?)rec.Phone ?? DBNull.Value),
                    ("@code", SqlDbType.NVarChar, rec.Code),
                    ("@st", SqlDbType.VarChar, rec.Status ?? "active"),
                    ("@hd", SqlDbType.Date, hireVal),
                    ("@end", SqlDbType.Date, rec.TerminationDate is null ? DBNull.Value : DateOnly.ParseExact(rec.TerminationDate, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture).ToDateTime(TimeOnly.MinValue)));
                importedRows++;
            }
        }

        var now = DateTime.UtcNow;
        var finalStatus = importedRows == 0
            ? "failed"
            : (rejectedRows > 0 ? "completed_with_errors" : "completed");

        await ExecCommand(
            c, t,
            "UPDATE operations.ImportJob " +
            "SET Status = @st, ImportedRows = @imp, RejectedRows = @rej, CompletedAtUtc = @now " +
            "WHERE SchoolId = @s AND ImportJobId = @id;",
            ct,
            ("@st", SqlDbType.VarChar, finalStatus),
            ("@imp", SqlDbType.Int, importedRows),
            ("@rej", SqlDbType.Int, rejectedRows),
            ("@now", SqlDbType.DateTime2, now),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, importJobId));

        var revAfter = await QueryRows(
            c, t,
            "SELECT RowVersion AS revision FROM operations.ImportJob WHERE SchoolId = @s AND ImportJobId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, importJobId));

        await Audit(c, t, a, schoolId, scope.Org, "integrations.import.committed", "operations.ImportJob", importJobId, new { finalStatus, totalRows, importedRows, rejectedRows }, ct);
        await t.CommitAsync(ct);

        return new
        {
            id = importJobId,
            status = finalStatus,
            totalRows,
            importedRows,
            rejectedRows,
            completedAt = now,
            revision = revAfter.Count > 0 ? revAfter[0]["revision"] : null
        };
    }

    // =========================================================================
    // 3. In-App Notifications & Alerts (الإشعارات والتنبيهات المباشرة)
    // =========================================================================

    public async Task<object> GetMyNotifications(AccountSession a, Guid school, bool unreadOnly = false, CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, null, ct);

        var where = "WHERE n.SchoolId = @s AND n.RecipientUserId = @u ";
        if (unreadOnly)
            where += "AND n.ReadAtUtc IS NULL ";

        var rows = await QueryRows(
            c, null,
            "SELECT n.NotificationId AS id, n.Title AS title, n.Body AS body, " +
            "n.CreatedAtUtc AS createdAt, n.ReadAtUtc AS readAt " +
            "FROM learning.Notification n " +
            where +
            "ORDER BY n.CreatedAtUtc DESC;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id));

        return new { records = rows };
    }

    public async Task<object> SendNotification(AccountSession a, Guid school, SendNotificationInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.Title, 200, "عنوان الإشعار");
        Text(x.Body, 2000, "نص الإشعار");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "notifications.manage", ct);

        var notificationId = Guid.NewGuid();
        var now = DateTime.UtcNow;

        await ExecCommand(
            c, t,
            "INSERT learning.Notification (NotificationId, SchoolId, RecipientUserId, Title, Body, CreatedAtUtc) " +
            "VALUES (@id, @s, @rec, @tit, @body, @now);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, notificationId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@rec", SqlDbType.UniqueIdentifier, x.RecipientUserId),
            ("@tit", SqlDbType.NVarChar, x.Title.Trim()),
            ("@body", SqlDbType.NVarChar, x.Body.Trim()),
            ("@now", SqlDbType.DateTime2, now));

        await Audit(c, t, a, schoolId, scope.Org, "notifications.sent", "learning.Notification", notificationId, new { x.RecipientUserId, x.Title }, ct);
        await t.CommitAsync(ct);

        return new { id = notificationId, createdAt = now };
    }

    public async Task<object> MarkAllNotificationsAsRead(AccountSession a,Guid school,CancellationToken ct)
    {
        var schoolId=School(a,school);
        await using var c=accounts.Connect(); await c.OpenAsync(ct);
        await Scope(c,null,a,schoolId,null,ct);
        var now=DateTime.UtcNow;
        var count=await ExecCommand(c,null,"UPDATE learning.Notification SET ReadAtUtc=@now WHERE SchoolId=@s AND RecipientUserId=@u AND ReadAtUtc IS NULL;",ct,
            ("@s",SqlDbType.UniqueIdentifier,schoolId),("@u",SqlDbType.UniqueIdentifier,a.Id),("@now",SqlDbType.DateTime2,now));
        return new { updated=count,readAt=now };
    }

    public async Task<object> MarkNotificationAsRead(AccountSession a, Guid school, Guid notificationId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, schoolId, null, ct);

        var now = DateTime.UtcNow;
        var rows = await ExecCommand(
            c, null,
            "UPDATE learning.Notification SET ReadAtUtc = @now " +
            "WHERE SchoolId = @s AND RecipientUserId = @u AND NotificationId = @id AND ReadAtUtc IS NULL;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@id", SqlDbType.UniqueIdentifier, notificationId),
            ("@now", SqlDbType.DateTime2, now));

        return new { success = rows > 0, readAt = now };
    }
}
