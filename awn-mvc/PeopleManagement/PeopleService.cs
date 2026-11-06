using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using Microsoft.Data.SqlClient;

namespace awn_mvc.PeopleManagement;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PersonInput(
    [Required, StringLength(100)] string GivenName,
    [Required, StringLength(100)] string FamilyName,
    [StringLength(100)] string? MiddleName,
    [StringLength(150)] string? PreferredName,
    DateOnly? DateOfBirth,
    [EmailAddress, StringLength(254)] string? Email,
    [StringLength(40)] string? Phone,
    [StringLength(50)] string? Number,
    string? Status, DateOnly? HireDate, DateOnly? TerminationDate,
    Guid? AccountId, string? Revision, string? PersonRevision, [StringLength(160)] string? Specialization = null);

public sealed class PeopleProblem(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}
internal sealed record ProfileDefinition(string Table, string Id, string? Number, string? Status, string[] Roles, string[] States);

public sealed class PeopleService(SqlAccountStore accounts, MemoryTicketStore tickets)
{
    private static ProfileDefinition Definition(string kind) => kind switch
    {
        "students" => new("people.StudentProfile", "StudentId", "StudentNumber", "Status", ["student"], ["active", "inactive", "withdrawn", "graduated", "archived"]),
        "employees" => new("people.EmployeeProfile", "EmployeeId", "EmployeeNumber", "EmploymentStatus", ["admin", "principal", "supervisor", "teacher", "school_admin", "finance_officer", "hr_officer", "payroll_officer", "admissions_officer", "receptionist", "service_staff", "clinic_staff", "transport_officer"], ["active", "on_leave", "terminated", "archived"]),
        "guardians" => new("people.GuardianProfile", "GuardianId", null, null, ["parent"], []),
        _ => throw new PeopleProblem(404, "نوع الملف غير معروف.")
    };
    private static bool Global(AccountSession a) => a.OrganizationId is null && a.SchoolId is null && a.SqlRole is "admin" or "platform_owner";
    private static SqlCommand Command(SqlConnection c, SqlTransaction? t, string sql, params (string Key, SqlDbType Type, object? Value)[] parameters)
    {
        var command = new SqlCommand(sql, c, t);
        foreach (var p in parameters)
            command.Parameters.Add(p.Key, p.Type).Value = p.Value ?? DBNull.Value;
        return command;
    }
    private static byte[] Version(string? value)
    {
        try
        {
            var bytes = Convert.FromBase64String(value ?? "");
            if (bytes.Length == 8)
                return bytes;
        }
        catch (FormatException) { }
        throw new PeopleProblem(409, "حدّث القائمة قبل إعادة الحفظ.");
    }
    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    private static async Task<Guid> Scope(SqlConnection c, SqlTransaction? t, AccountSession actor, Guid school, string kind, bool write, CancellationToken ct)
    {
        if (!await SqlPermissionGate.AllowsAsync(c, t, actor, "profiles." + kind + (write ? ".manage" : ".read"), ct))
            throw new PeopleProblem(403, "لا تملك صلاحية إدارة ملفات الأشخاص.");
        await using var command = Command(c, t, """
            SELECT s.OrganizationId FROM core.School s JOIN core.Organization o ON o.OrganizationId=s.OrganizationId
            WHERE s.SchoolId=@school AND s.Status='active' AND o.Status='active'
              AND (@global=1 OR (s.OrganizationId=@org AND (@ownSchool IS NULL OR s.SchoolId=@ownSchool)));
            """, ("@school", SqlDbType.UniqueIdentifier, school), ("@global", SqlDbType.Bit, Global(actor)), ("@org", SqlDbType.UniqueIdentifier, actor.OrganizationId), ("@ownSchool", SqlDbType.UniqueIdentifier, actor.SchoolId));
        if (await command.ExecuteScalarAsync(ct) is not Guid organization)
            throw new PeopleProblem(404, "المدرسة غير متاحة لهذا الحساب.");
        await using var license = Command(c, t, "EXEC core.AssertOrganizationLicense @OrganizationId=@id;", ("@id", SqlDbType.UniqueIdentifier, organization));
        await license.ExecuteNonQueryAsync(ct);
        return organization;
    }
    // Guardians are global people records. Their school visibility comes only from an actual parent account's school membership.
    private const string GuardianScope = """
        EXISTS(SELECT 1 FROM security.UserAccount gu JOIN security.SchoolMembership gm ON gm.UserId=gu.UserId
          WHERE gu.PersonId=x.PersonId AND gm.SchoolId=@school AND gm.MemberType='parent' AND gm.Status='active'
            AND gm.ValidFrom<=CONVERT(date,SYSUTCDATETIME()) AND (gm.ValidTo IS NULL OR gm.ValidTo>=CONVERT(date,SYSUTCDATETIME())))
        """;
    private static string Filter(string kind) => kind == "guardians" ? GuardianScope : "x.SchoolId=@school";
    private static string Columns(string kind, ProfileDefinition d) => $"x.{d.Id} AS id,x.PersonId AS personId,p.GivenName AS givenName,p.FamilyName AS familyName,p.MiddleName AS middleName,p.PreferredName AS preferredName,p.DateOfBirth AS dateOfBirth,p.PrimaryEmail AS email,p.PrimaryPhone AS phone,p.RowVersion AS personRevision," +
        (kind == "guardians" ? "p.RowVersion" : "x.RowVersion") + " AS revision," + (d.Number is null ? "CAST(NULL AS nvarchar(50))" : $"x.{d.Number}") + " AS number," + (d.Status is null ? "CAST(NULL AS varchar(20))" : $"x.{d.Status}") + " AS status," +
        (kind == "employees" ? "x.HireDate,x.TerminationDate,x.Specialization" : "CAST(NULL AS date) AS HireDate,CAST(NULL AS date) AS TerminationDate,CAST(NULL AS nvarchar(160)) AS Specialization") + """
        ,(SELECT TOP(1) u.UserId FROM security.UserAccount u WHERE u.PersonId=x.PersonId ORDER BY u.UserId) AS accountId,
        (SELECT TOP(1) u.Username FROM security.UserAccount u WHERE u.PersonId=x.PersonId ORDER BY u.UserId) AS username
        """;
    private static Dictionary<string, object?> Row(SqlDataReader reader)
    {
        var row = new Dictionary<string, object?>();
        for (var i = 0; i < reader.FieldCount; i++)
        {
            var key = reader.GetName(i);
            key = char.ToLowerInvariant(key[0]) + key[1..];
            row[key] = reader.IsDBNull(i) ? null : reader.GetValue(i) switch
            {
                byte[] b => Convert.ToBase64String(b),
                DateTime dt => DateOnly.FromDateTime(dt),
                var other => other
            };
        }
        return row;
    }
    private static async Task<Dictionary<string, object?>?> Find(SqlConnection c, SqlTransaction t, string kind, ProfileDefinition d, Guid school, Guid id, CancellationToken ct)
    {
        await using var command = Command(c, t, $"SELECT {Columns(kind, d)} FROM {d.Table} x WITH(UPDLOCK,HOLDLOCK) JOIN people.Person p WITH(UPDLOCK,HOLDLOCK) ON p.PersonId=x.PersonId WHERE x.{d.Id}=@id AND {Filter(kind)};", ("@id", SqlDbType.UniqueIdentifier, id), ("@school", SqlDbType.UniqueIdentifier, school));
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? Row(reader) : null;
    }
    public async Task<object> ListAsync(AccountSession actor, Guid school, string kind, int offset, int limit, string? search, bool includeArchived, CancellationToken ct)
    {
        var d = Definition(kind);
        if (offset < 0 || limit is < 1 or > 200 || search?.Length > 100)
            throw new PeopleProblem(400, "خيارات البحث أو عرض السجلات غير صالحة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, actor, school, kind, false, ct);
        var where = Filter(kind) + (d.Status is not null && !includeArchived ? $" AND x.{d.Status}<>'archived'" : "") + " AND (@q IS NULL OR CHARINDEX(@q,CONCAT(p.GivenName,N' ',p.MiddleName,N' ',p.FamilyName,N' ',p.PreferredName" + (d.Number is null ? "" : $",N' ',x.{d.Number}") + "))>0)";
        var parameters = new (string, SqlDbType, object?)[] { ("@school", SqlDbType.UniqueIdentifier, school), ("@q", SqlDbType.NVarChar, Clean(search)), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Command(c, null, $"SELECT COUNT(*) FROM {d.Table} x JOIN people.Person p ON p.PersonId=x.PersonId WHERE {where};", parameters);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        await using var command = Command(c, null, $"SELECT {Columns(kind, d)} FROM {d.Table} x JOIN people.Person p ON p.PersonId=x.PersonId WHERE {where} ORDER BY p.GivenName,p.FamilyName,x.{d.Id} OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", parameters);
        var records = new List<object>();
        await using (var reader = await command.ExecuteReaderAsync(ct))
        while (await reader.ReadAsync(ct))
            records.Add(Row(reader));
        return new
        {
            records,
            total,
            offset,
            limit,
            canManage = await SqlPermissionGate.AllowsAsync(c, null, actor, "profiles." + kind + ".manage", ct)
        };
    }
    public async Task<object> CandidatesAsync(AccountSession actor, Guid school, string kind, int offset, int limit, string? search, CancellationToken ct)
    {
        var d = Definition(kind);
        if (offset < 0 || limit is < 1 or > 200 || search?.Length > 100)
            throw new PeopleProblem(400, "خيارات البحث غير صالحة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, actor, school, kind, false, ct);
        var roles = string.Join(',', d.Roles.Select((_, i) => "@r" + i));
        var where = $"""
            u.Status='active' AND p.PersonId IS NOT NULL AND
            EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId
              JOIN security.SchoolMembership m ON m.UserId=ur.UserId AND m.SchoolId=ur.SchoolId AND m.MemberType=r.Code
              WHERE ur.UserId=u.UserId AND ur.SchoolId=@school AND r.Code IN ({roles}) AND ur.Status='active'
                AND ur.ValidFrom<=SYSUTCDATETIME() AND (ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())
                AND m.Status='active' AND m.ValidFrom<=CONVERT(date,SYSUTCDATETIME()) AND (m.ValidTo IS NULL OR m.ValidTo>=CONVERT(date,SYSUTCDATETIME())))
            AND NOT EXISTS(SELECT 1 FROM {d.Table} x WHERE x.PersonId=p.PersonId{(kind == "guardians" ? "" : " AND x.SchoolId=@school")})
            AND (@q IS NULL OR CHARINDEX(@q,CONCAT(u.Username,N' ',p.GivenName,N' ',p.FamilyName))>0)
            """;
        var parameters = new List<(string, SqlDbType, object?)> { ("@school", SqlDbType.UniqueIdentifier, school), ("@q", SqlDbType.NVarChar, Clean(search)), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        for (var i = 0; i < d.Roles.Length; i++)
            parameters.Add(("@r" + i, SqlDbType.VarChar, d.Roles[i]));
        await using var count = Command(c, null, $"SELECT COUNT(*) FROM security.UserAccount u JOIN people.Person p ON p.PersonId=u.PersonId WHERE {where};", parameters.ToArray());
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        await using var cmd = Command(c, null, $"SELECT u.UserId AS id,u.Username AS username,p.GivenName AS givenName,p.FamilyName AS familyName,p.MiddleName AS middleName,p.PreferredName AS preferredName,p.DateOfBirth AS dateOfBirth,p.PrimaryEmail AS email,p.PrimaryPhone AS phone,p.RowVersion AS personRevision FROM security.UserAccount u JOIN people.Person p ON p.PersonId=u.PersonId WHERE {where} ORDER BY u.Username,u.UserId OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", parameters.ToArray());
        var records = new List<object>();
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            records.Add(Row(reader));
        return new
        {
            records,
            total,
            offset,
            limit
        };
    }
    private static void Validate(string kind, ProfileDefinition d, PersonInput x, bool create)
    {
        if (Clean(x.GivenName) is null || Clean(x.FamilyName) is null || x.DateOfBirth > DateOnly.FromDateTime(DateTime.UtcNow))
            throw new PeopleProblem(400, "أدخل الاسم الأول والعائلة وتاريخ ميلاد لا يقع في المستقبل.");
        if (kind == "guardians")
        {
            if (x.AccountId is null)
                throw new PeopleProblem(400, "اختر حساب ولي أمر تابعًا للمدرسة.");
            if (Clean(x.Number) is not null || x.Status is not null || x.HireDate is not null || x.TerminationDate is not null)
                throw new PeopleProblem(400, "ملف ولي الأمر لا يحتوي رقمًا وظيفيًا أو حالة توظيف.");
        }
        else
        {
            if (Clean(x.Number) is null || !d.States.Contains(x.Status ?? ""))
                throw new PeopleProblem(400, "أدخل رقم الملف وحالة صحيحة.");
            if (create && x.Status == "archived")
                throw new PeopleProblem(400, "أنشئ الملف قبل أرشفته.");
        }
        if (kind != "employees" && (x.HireDate is not null || x.TerminationDate is not null))
            throw new PeopleProblem(400, "تواريخ التوظيف مخصصة لملف الموظف.");
        if (kind == "employees" && ((x.TerminationDate is not null && (x.HireDate is null || x.TerminationDate < x.HireDate)) || (x.HireDate is not null && x.DateOfBirth is not null && x.HireDate < x.DateOfBirth)))
            throw new PeopleProblem(400, "تحقق من تواريخ الميلاد والتعيين وانتهاء الخدمة.");
        if (kind == "employees" && x.Status == "terminated" && x.TerminationDate is null)
            throw new PeopleProblem(400, "انتهاء الخدمة يحتاج تاريخ نهاية.");
        if (kind == "employees" && x.Status is "active" or "on_leave" && x.TerminationDate is not null)
            throw new PeopleProblem(400, "أزل تاريخ نهاية الخدمة قبل تفعيل الموظف.");
    }
    private static async Task<bool> Exists(SqlConnection c, SqlTransaction t, string sql, Guid person, Guid school, Guid id, CancellationToken ct)
    {
        await using var cmd = Command(c, t, sql, ("@person", SqlDbType.UniqueIdentifier, person), ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0;
    }
    public async Task<Guid> SaveAsync(AccountSession actor, Guid school, string kind, Guid? id, PersonInput input, CancellationToken ct)
    {
        var d = Definition(kind);
        Validate(kind, d, input, id is null);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var org = await Scope(c, t, actor, school, kind, true, ct);
        var target = id ?? Guid.NewGuid();
        var old = id is null ? null : await Find(c, t, kind, d, school, target, ct) ?? throw new PeopleProblem(404, "الملف غير موجود في المدرسة المحددة.");
        if (old is not null)
        {
            if (!Version(input.Revision).SequenceEqual(Convert.FromBase64String((string)old["revision"]!)) || !Version(input.PersonRevision).SequenceEqual(Convert.FromBase64String((string)old["personRevision"]!)))
                throw new PeopleProblem(409, "تغيّرت بيانات الملف أو الشخص. حدّث القائمة قبل الحفظ.");
            if ((string?)old["status"] == "archived")
                throw new PeopleProblem(409, "الملف المؤرشف محفوظ للقراءة فقط.");
            if (old["accountId"] is Guid linked && input.AccountId != linked)
                throw new PeopleProblem(409, "لا يمكن فك أو استبدال حساب ملف مرتبط. راجع إدارة الحسابات.");
        }
        var person = old?["personId"] is Guid existing ? existing : Guid.NewGuid();
        Guid? accountPerson = null;
        if (input.AccountId is Guid user)
        {
            var roles = string.Join(',', d.Roles.Select((_, i) => "@r" + i));
            await using var account = Command(c, t, $"""
                SELECT u.PersonId,p.RowVersion FROM security.UserAccount u WITH(UPDLOCK,HOLDLOCK) JOIN people.Person p WITH(UPDLOCK,HOLDLOCK) ON p.PersonId=u.PersonId
                WHERE u.UserId=@user AND (@existing=1 OR (u.Status='active' AND EXISTS(
                  SELECT 1 FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId
                  JOIN security.SchoolMembership m ON m.UserId=ur.UserId AND m.SchoolId=ur.SchoolId AND m.MemberType=r.Code
                  WHERE ur.UserId=u.UserId AND ur.SchoolId=@school AND r.Code IN ({roles})
                    AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND (ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())
                    AND m.Status='active' AND m.ValidFrom<=CONVERT(date,SYSUTCDATETIME()) AND (m.ValidTo IS NULL OR m.ValidTo>=CONVERT(date,SYSUTCDATETIME())))));
                """, ("@user", SqlDbType.UniqueIdentifier, user), ("@school", SqlDbType.UniqueIdentifier, school), ("@existing", SqlDbType.Bit, old?["accountId"] is Guid));
            for (var i = 0; i < d.Roles.Length; i++)
                account.Parameters.Add("@r" + i, SqlDbType.VarChar, 60).Value = d.Roles[i];
            await using (var reader = await account.ExecuteReaderAsync(ct))
            {
                if (!await reader.ReadAsync(ct))
                    throw new PeopleProblem(400, "الحساب لا يحمل دورًا وعضوية مناسبين في المدرسة المحددة.");
                accountPerson = reader.GetGuid(0);
                if (old is null && !Version(input.PersonRevision).SequenceEqual(reader.GetFieldValue<byte[]>(1)))
                    throw new PeopleProblem(409, "تغيّرت بيانات صاحب الحساب. أعد اختياره قبل الحفظ.");
            }
            if (await Exists(c, t, "SELECT COUNT(*) FROM security.UserAccount WITH(UPDLOCK,HOLDLOCK) WHERE PersonId=@person AND UserId<>@id;", accountPerson.Value, school, user, ct))
                throw new PeopleProblem(409, "هذا الشخص مرتبط بأكثر من حساب؛ راجع مدير المنظومة قبل الربط.");
            if (old is null)
                person = accountPerson.Value;
            else if (accountPerson != person)
            {
                if (await Exists(c, t, "SELECT (SELECT COUNT(*) FROM people.StudentProfile WITH(UPDLOCK,HOLDLOCK) WHERE PersonId=@person)+(SELECT COUNT(*) FROM people.EmployeeProfile WITH(UPDLOCK,HOLDLOCK) WHERE PersonId=@person)+(SELECT COUNT(*) FROM people.GuardianProfile WITH(UPDLOCK,HOLDLOCK) WHERE PersonId=@person)+(SELECT COUNT(*) FROM admissions.Application WITH(UPDLOCK,HOLDLOCK) WHERE ApplicantPersonId=@person)+(SELECT COUNT(*) FROM operations.IncidentParty WITH(UPDLOCK,HOLDLOCK) WHERE PersonId=@person)+(SELECT COUNT(*) FROM security.UserAccount WITH(UPDLOCK,HOLDLOCK) WHERE PersonId=@person AND UserId<>@id);", accountPerson.Value, school, user, ct))
                    throw new PeopleProblem(409, "صاحب الحساب مرتبط بملفات أخرى؛ لا يمكن دمج الشخصين تلقائيًا.");
                await using var link = Command(c, t, "UPDATE security.UserAccount SET PersonId=@person WHERE UserId=@user;", ("@person", SqlDbType.UniqueIdentifier, person), ("@user", SqlDbType.UniqueIdentifier, user));
                await link.ExecuteNonQueryAsync(ct);
            }
        }
        // A school administrator must not change a shared identity used in another school's records.
        if (!Global(actor) && await Exists(c, t, """
            SELECT (SELECT COUNT(*) FROM people.StudentProfile WHERE PersonId=@person AND SchoolId<>@school)
              +(SELECT COUNT(*) FROM people.EmployeeProfile WHERE PersonId=@person AND SchoolId<>@school)
              +(SELECT COUNT(*) FROM admissions.Application WHERE ApplicantPersonId=@person AND SchoolId<>@school)
              +(SELECT COUNT(*) FROM operations.IncidentParty WHERE PersonId=@person AND SchoolId<>@school)
              +(SELECT COUNT(*) FROM security.UserAccount u JOIN security.UserRole ur ON ur.UserId=u.UserId
                WHERE u.PersonId=@person AND (ur.SchoolId IS NULL OR ur.SchoolId<>@school) AND ur.Status='active');
            """, person, school, target, ct))
            throw new PeopleProblem(403, "بيانات الشخص مشتركة خارج المدرسة. تعديلها يحتاج مدير المنظومة.");
        if (await Exists(c, t, $"SELECT COUNT(*) FROM {d.Table} WITH(UPDLOCK,HOLDLOCK) WHERE PersonId=@person AND {d.Id}<>@id" + (kind == "guardians" ? "" : " AND SchoolId=@school") + ";", person, school, target, ct))
            throw new PeopleProblem(409, "يوجد ملف من النوع نفسه لهذا الشخص.");
        if (d.Number is not null)
        {
            await using var unique = Command(c, t, $"SELECT COUNT(*) FROM {d.Table} WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND {d.Number}=@number AND {d.Id}<>@id;", ("@school", SqlDbType.UniqueIdentifier, school), ("@number", SqlDbType.NVarChar, input.Number!.Trim()), ("@id", SqlDbType.UniqueIdentifier, target));
            if (Convert.ToInt32(await unique.ExecuteScalarAsync(ct)) > 0)
                throw new PeopleProblem(409, "رقم الملف مستخدم في هذه المدرسة.");
        }
        if (kind == "students" && input.Status != "active" && await Exists(c, t, "SELECT COUNT(*) FROM people.StudentEnrollment WITH(UPDLOCK,HOLDLOCK) WHERE StudentId=@id AND SchoolId=@school AND Status='active';", person, school, target, ct))
            throw new PeopleProblem(409, "أغلق تسجيلات الطالب النشطة قبل تغيير حالة ملفه.");
        if (kind == "employees" && input.Status is "terminated" or "archived" && await Exists(c, t, "SELECT COUNT(*) FROM academic.TeachingAssignment WITH(UPDLOCK,HOLDLOCK) WHERE EmployeeId=@id AND SchoolId=@school AND Status='active';", person, school, target, ct))
            throw new PeopleProblem(409, "توجد إسنادات تدريس نشطة؛ أنهها قبل إغلاق ملف الموظف.");
        if (kind == "employees" && input.Status is "terminated" or "archived" && await Exists(c, t, "SELECT COUNT(*) FROM hr.EmploymentContract WITH(UPDLOCK,HOLDLOCK) WHERE EmployeeId=@id AND SchoolId=@school AND Status='active';", person, school, target, ct))
            throw new PeopleProblem(409, "يوجد عقد عمل نشط؛ أغلقه قبل إغلاق ملف الموظف.");
        await using (var savePerson = Command(c, t, """
            IF EXISTS(SELECT 1 FROM people.Person WITH(UPDLOCK,HOLDLOCK) WHERE PersonId=@person)
              UPDATE people.Person SET GivenName=@given,FamilyName=@family,MiddleName=@middle,PreferredName=@preferred,DateOfBirth=@dob,PrimaryEmail=@email,PrimaryPhone=@phone WHERE PersonId=@person;
            ELSE INSERT people.Person(PersonId,GivenName,FamilyName,MiddleName,PreferredName,DateOfBirth,PrimaryEmail,PrimaryPhone)
              VALUES(@person,@given,@family,@middle,@preferred,@dob,@email,@phone);
            """, ("@person", SqlDbType.UniqueIdentifier, person), ("@given", SqlDbType.NVarChar, input.GivenName.Trim()), ("@family", SqlDbType.NVarChar, input.FamilyName.Trim()), ("@middle", SqlDbType.NVarChar, Clean(input.MiddleName)), ("@preferred", SqlDbType.NVarChar, Clean(input.PreferredName)), ("@dob", SqlDbType.Date, input.DateOfBirth?.ToDateTime(TimeOnly.MinValue)), ("@email", SqlDbType.NVarChar, Clean(input.Email)), ("@phone", SqlDbType.NVarChar, Clean(input.Phone))))
            await savePerson.ExecuteNonQueryAsync(ct);
        var sql = id is null ? $"INSERT {d.Table}({d.Id},PersonId" + (kind == "guardians" ? ") VALUES(@id,@person);" : $",SchoolId,{d.Number},{d.Status}" + (kind == "employees" ? ",HireDate,TerminationDate,Specialization" : "") + ") VALUES(@id,@person,@school,@number,@status" + (kind == "employees" ? ",@hire,@end,@specialization" : "") + ");") :
            kind == "guardians" ? "SELECT 1;" : $"UPDATE {d.Table} SET {d.Number}=@number,{d.Status}=@status" + (kind == "employees" ? ",HireDate=@hire,TerminationDate=@end,Specialization=@specialization" : "") + $" WHERE {d.Id}=@id AND SchoolId=@school;";
        await using (var save = Command(c, t, sql, ("@specialization", SqlDbType.NVarChar, Clean(input.Specialization)), ("@id", SqlDbType.UniqueIdentifier, target), ("@person", SqlDbType.UniqueIdentifier, person), ("@school", SqlDbType.UniqueIdentifier, school), ("@number", SqlDbType.NVarChar, Clean(input.Number)), ("@status", SqlDbType.VarChar, input.Status), ("@hire", SqlDbType.Date, input.HireDate?.ToDateTime(TimeOnly.MinValue)), ("@end", SqlDbType.Date, input.TerminationDate?.ToDateTime(TimeOnly.MinValue))))
            await save.ExecuteNonQueryAsync(ct);
        var metadata = JsonSerializer.Serialize(new
        {
            accountId = input.AccountId,
            linkedFromPersonId = accountPerson != person ? accountPerson : null
        });
        await using (var audit = Command(c, t, "INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@org,@school,@actor,@action,@entity,@id,'success',@metadata);", ("@org", SqlDbType.UniqueIdentifier, org), ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@action", SqlDbType.VarChar, $"people.{kind}." + (id is null ? "create" : input.Status == "archived" ? "archive" : "update")), ("@entity", SqlDbType.VarChar, d.Table), ("@id", SqlDbType.NVarChar, target.ToString()), ("@metadata", SqlDbType.NVarChar, metadata)))
            await audit.ExecuteNonQueryAsync(ct);
        await t.CommitAsync(ct);
        if (input.AccountId is Guid linkedUser && accountPerson is not null && accountPerson != person)
            tickets.RevokeUser(linkedUser);
        return target;
    }
}
