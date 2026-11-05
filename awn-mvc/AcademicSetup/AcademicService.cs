using System.Data;
using System.Text;
using System.Text.Json;
using awn_mvc.AccountManagement;
using awn_mvc.Authentication;
using Microsoft.Data.SqlClient;

namespace awn_mvc.AcademicSetup;

public sealed class AcademicService(SqlAccountStore accounts)
{
    private static bool Global(AccountSession a) => a.OrganizationId is null && a.SchoolId is null && a.SqlRole is "admin" or "platform_owner";
    private static SqlCommand Command(SqlConnection c, SqlTransaction? t, string sql, params (string Key, SqlDbType Type, object? Value)[] parameters)
    {
        var command = new SqlCommand(sql, c, t);
        foreach (var p in parameters)
            command.Parameters.Add(p.Key, p.Type).Value = p.Value ?? DBNull.Value;
        return command;
    }

    public async Task<object> SchoolsAsync(AccountSession actor, CancellationToken cancellation)
    {
        await using var connection = accounts.Connect();
        await connection.OpenAsync(cancellation);
        if (!await SqlPermissionGate.AllowsAsync(connection, null, actor, "school.read", cancellation))
            throw new AcademicProblem(403, "لا تملك صلاحية عرض الإعداد الأكاديمي.");
        var manage = await SqlPermissionGate.AllowsAsync(connection, null, actor, "school.manage", cancellation);
        await using var command = Command(connection, null, """
            SELECT s.SchoolId,s.Name,o.Name FROM core.School s JOIN core.Organization o ON o.OrganizationId=s.OrganizationId
            WHERE s.Status='active' AND o.Status='active' AND
              (@global=1 OR (s.OrganizationId=@org AND (@school IS NULL OR s.SchoolId=@school)))
            ORDER BY o.Name,s.Name,s.SchoolId;
            """, ("@global", SqlDbType.Bit, Global(actor)), ("@org", SqlDbType.UniqueIdentifier, actor.OrganizationId), ("@school", SqlDbType.UniqueIdentifier, actor.SchoolId));
        var schools = new List<object>();
        await using var reader = await command.ExecuteReaderAsync(cancellation);
        while (await reader.ReadAsync(cancellation))
            schools.Add(new
            {
                id = reader.GetGuid(0),
                name = reader.GetString(1),
                organization = reader.GetString(2),
                canManage = manage
            });
        return new
        {
            schools
        };
    }

    private static async Task<Guid> RequireScopeAsync(SqlConnection c, SqlTransaction? t, AccountSession actor, Guid school, bool write, CancellationToken cancellation)
    {
        if (!await SqlPermissionGate.AllowsAsync(c, t, actor, write ? "school.manage" : "academic.read", cancellation))
            throw new AcademicProblem(403, "لا تملك صلاحية هذا الإجراء الأكاديمي.");
        await using var command = Command(c, t, """
            SELECT s.OrganizationId FROM core.School s JOIN core.Organization o ON o.OrganizationId=s.OrganizationId
            WHERE s.SchoolId=@id AND s.Status='active' AND o.Status='active'
              AND (@global=1 OR (s.OrganizationId=@org AND (@school IS NULL OR s.SchoolId=@school)));
            """, ("@id", SqlDbType.UniqueIdentifier, school), ("@global", SqlDbType.Bit, Global(actor)), ("@org", SqlDbType.UniqueIdentifier, actor.OrganizationId), ("@school", SqlDbType.UniqueIdentifier, actor.SchoolId));
        if (await command.ExecuteScalarAsync(cancellation) is not Guid organization)
            throw new AcademicProblem(404, "المدرسة غير متاحة لهذا الحساب.");
        await using var license = Command(c, t, "EXEC core.AssertOrganizationLicense @OrganizationId=@org;", ("@org", SqlDbType.UniqueIdentifier, organization));
        await license.ExecuteNonQueryAsync(cancellation);
        return organization;
    }

    private static string Columns(AcademicDefinition d) => $"{d.Id} AS id,Code AS code,Name AS name,Status AS status,RowVersion AS revision" + string.Concat(d.Fields.Select(f => $",{f.Column} AS {f.Key}"));
    private static Dictionary<string, object?> Record(SqlDataReader reader)
    {
        var row = new Dictionary<string, object?>();
        for (var i = 0; i < reader.FieldCount; i++)
        {
            var value = reader.IsDBNull(i) ? null : reader.GetValue(i);
            row[reader.GetName(i)] = value switch
            {
                byte[] b => Convert.ToBase64String(b),
                DateTime date => DateOnly.FromDateTime(date),
                _ => value
            };
        }
        return row;
    }
    private static async Task<Dictionary<string, object?>?> FindAsync(SqlConnection c, SqlTransaction? t, AcademicDefinition d, Guid school, Guid id, CancellationToken cancellation)
    {
        await using var command = Command(c, t, $"SELECT {Columns(d)} FROM {d.Table}" + (t is null ? "" : " WITH(UPDLOCK,HOLDLOCK)") + $" WHERE SchoolId=@school AND {d.Id}=@id;", ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        await using var reader = await command.ExecuteReaderAsync(cancellation);
        return await reader.ReadAsync(cancellation) ? Record(reader) : null;
    }
    public async Task<object> ListAsync(AccountSession actor, Guid school, string section, int offset, int limit, bool includeArchived, CancellationToken cancellation)
    {
        var d = AcademicDefinitions.Get(section);
        if (offset < 0 || limit is < 1 or > 200)
            throw new AcademicProblem(400, "خيارات عرض السجلات غير صالحة.");
        await using var connection = accounts.Connect();
        await connection.OpenAsync(cancellation);
        await RequireScopeAsync(connection, null, actor, school, false, cancellation);
        var filter = includeArchived ? "" : " AND Status<>'archived'";
        await using var count = Command(connection, null, $"SELECT COUNT(*) FROM {d.Table} WHERE SchoolId=@school{filter};", ("@school", SqlDbType.UniqueIdentifier, school));
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(cancellation));
        await using var command = Command(connection, null, $"SELECT {Columns(d)} FROM {d.Table} WHERE SchoolId=@school{filter} ORDER BY Code,{d.Id} OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ("@school", SqlDbType.UniqueIdentifier, school), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit));
        var records = new List<object>();
        await using (var reader = await command.ExecuteReaderAsync(cancellation))
        while (await reader.ReadAsync(cancellation))
            records.Add(Record(reader));
        var canManage = await SqlPermissionGate.AllowsAsync(connection, null, actor, "school.manage", cancellation);
        return new
        {
            records,
            total,
            offset,
            limit,
            canManage
        };
    }

    private static object? Value(AcademicInput x, string key) => key switch
    {
        "startDate" => x.StartDate?.ToDateTime(TimeOnly.MinValue),
        "endDate" => x.EndDate?.ToDateTime(TimeOnly.MinValue),
        "yearId" => x.YearId,
        "stageId" => x.StageId,
        "gradeId" => x.GradeId,
        "sortOrder" => x.SortOrder,
        "sequenceNo" => x.SequenceNo,
        "capacity" => x.Capacity,
        _ => throw new InvalidOperationException()
    };
    private static void Validate(AcademicDefinition d, AcademicInput x, bool create)
    {
        if (x.Code.Trim().Length == 0 || x.Code.Trim().Normalize(NormalizationForm.FormKC).Length > d.CodeLength || x.Name.Trim().Length == 0 || x.Name.Trim().Length > d.NameLength)
            throw new AcademicProblem(400, "تحقق من اسم السجل ورمزه وطولهما.");
        if (!d.Statuses.Contains(x.Status))
            throw new AcademicProblem(400, "حالة السجل غير صالحة.");
        if (create && x.Status == "archived")
            throw new AcademicProblem(400, "أنشئ السجل أولًا قبل أرشفته.");
        if (d.Key is "years" or "terms" && (x.StartDate is null || x.EndDate is null || x.StartDate > x.EndDate))
            throw new AcademicProblem(400, "تاريخ البداية والنهاية مطلوبان، ويجب أن تسبق البداية النهاية أو تساويها.");
        if (d.Key is "stages" or "grades" && (x.SortOrder is null or < 0 or > 32767))
            throw new AcademicProblem(400, "ترتيب المرحلة أو الصف يجب أن يكون رقمًا من 0 إلى 32767.");
        if (d.Key == "terms" && (x.YearId is null || x.SequenceNo is null or < 1 or > 32767))
            throw new AcademicProblem(400, "اختر السنة وأدخل ترتيبًا صحيحًا للفصل.");
        if (d.Key == "grades" && x.StageId is null)
            throw new AcademicProblem(400, "اختر مرحلة تعليمية.");
        if (d.Key == "classes" && (x.YearId is null || x.GradeId is null || x.Capacity is < 1 or > 32767))
            throw new AcademicProblem(400, "اختر السنة والصف، وأدخل سعة موجبة إن حددتها.");
    }
    private static async Task<bool> ExistsAsync(SqlConnection c, SqlTransaction t, string sql, Guid school, Guid id, CancellationToken cancellation, params (string Key, SqlDbType Type, object? Value)[] extra)
    {
        await using var command = Command(c, t, sql, [("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), .. extra]);
        return Convert.ToInt32(await command.ExecuteScalarAsync(cancellation)) > 0;
    }

    private static async Task ValidateRelationsAsync(SqlConnection c, SqlTransaction t, AcademicDefinition d, Guid school, Guid id, AcademicInput x, Dictionary<string, object?>? old, CancellationToken cancellation)
    {
        async Task<Dictionary<string, object?>> Parent(string kind, Guid? parentId)
        {
            if (parentId is not Guid key)
                throw new AcademicProblem(400, "المرجع المطلوب غير محدد.");
            return await FindAsync(c, t, AcademicDefinitions.Get(kind), school, key, cancellation) ?? throw new AcademicProblem(400, "المرجع لا ينتمي إلى المدرسة المحددة.");
        }
        if (d.Key is "terms" or "classes")
        {
            var year = await Parent("years", x.YearId);
            if ((string)year["status"]! == "archived" || ((string)year["status"]! == "closed" && x.Status != "archived"))
                throw new AcademicProblem(409, "السنة مغلقة أو مؤرشفة ولا تسمح بهذا الإجراء.");
            if (d.Key == "terms")
            {
                if (x.StartDate < (DateOnly)year["startDate"]! || x.EndDate > (DateOnly)year["endDate"]!)
                    throw new AcademicProblem(400, "تواريخ الفصل يجب أن تكون ضمن السنة الدراسية.");
                if (x.Status == "active" && (string)year["status"]! != "active")
                    throw new AcademicProblem(409, "تفعيل الفصل يتطلب سنة دراسية نشطة.");
            }
        }
        if (d.Key == "grades" || d.Key == "subjects" && x.StageId is not null)
        {
            var stage = await Parent("stages", x.StageId);
            if ((string)stage["status"]! == "archived" || (x.Status == "active" && (string)stage["status"]! != "active"))
                throw new AcademicProblem(409, "المرحلة غير متاحة لهذه الحالة.");
        }
        if (d.Key == "classes")
        {
            var grade = await Parent("grades", x.GradeId);
            if ((string)grade["status"]! == "archived" || (x.Status == "active" && (string)grade["status"]! != "active"))
                throw new AcademicProblem(409, "الصف غير متاح لهذه الحالة.");
        }
        if (d.Key is "years" or "terms" && x.Status != "archived")
        {
            var yearFilter = d.Key == "terms" ? " AND SchoolYearId=@year" : "";
            if (await ExistsAsync(c, t, $"SELECT COUNT(*) FROM {d.Table} WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND {d.Id}<>@id AND Status<>'archived'{yearFilter} AND StartDate<=@end AND EndDate>=@start;", school, id, cancellation, ("@year", SqlDbType.UniqueIdentifier, x.YearId), ("@start", SqlDbType.Date, x.StartDate!.Value.ToDateTime(TimeOnly.MinValue)), ("@end", SqlDbType.Date, x.EndDate!.Value.ToDateTime(TimeOnly.MinValue))))
                throw new AcademicProblem(409, d.Key == "years" ? "تتوفر سنة أخرى تتداخل مع هذه التواريخ." : "الفصل يتداخل مع فصل آخر في السنة نفسها.");
        }
        if (d.Key == "years")
        {
            if (await ExistsAsync(c, t, "SELECT COUNT(*) FROM core.AcademicTerm WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND SchoolYearId=@id AND (StartDate<@start OR EndDate>@end);", school, id, cancellation, ("@start", SqlDbType.Date, x.StartDate!.Value.ToDateTime(TimeOnly.MinValue)), ("@end", SqlDbType.Date, x.EndDate!.Value.ToDateTime(TimeOnly.MinValue))))
                throw new AcademicProblem(409, "تعديل التواريخ يخرج فصلًا قائمًا عن نطاق السنة.");
            if (x.Status is "planned" or "closed" && await ExistsAsync(c, t, "SELECT COUNT(*) FROM core.AcademicTerm WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND SchoolYearId=@id AND Status='active';", school, id, cancellation))
                throw new AcademicProblem(409, "يوجد فصل نشط؛ أغلقه قبل تغيير حالة السنة.");
        }
        if (x.Status == "active" && d.Key is "years" or "terms")
        {
            var filter = d.Key == "terms" ? " AND SchoolYearId=@year" : "";
            if (await ExistsAsync(c, t, $"SELECT COUNT(*) FROM {d.Table} WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND {d.Id}<>@id AND Status='active'{filter};", school, id, cancellation, ("@year", SqlDbType.UniqueIdentifier, x.YearId)))
                throw new AcademicProblem(409, d.Key == "years" ? "توجد سنة دراسية نشطة؛ غيّر حالتها أولًا." : "يوجد فصل نشط في السنة نفسها؛ أغلقه أولًا.");
        }
        if (d.Key == "years" && x.Status == "closed" && await ExistsAsync(c, t, "SELECT (SELECT COUNT(*) FROM core.AcademicTerm WHERE SchoolId=@school AND SchoolYearId=@id AND Status IN ('planned','active'))+(SELECT COUNT(*) FROM academic.ClassSection WHERE SchoolId=@school AND SchoolYearId=@id AND Status='active')+(SELECT COUNT(*) FROM people.StudentEnrollment WHERE SchoolId=@school AND SchoolYearId=@id AND Status='active')+(SELECT COUNT(*) FROM academic.TeachingAssignment WHERE SchoolId=@school AND SchoolYearId=@id AND Status='active');", school, id, cancellation))
            throw new AcademicProblem(409, "أغلق الفصول والشعب وأنهِ الإسنادات والتسجيلات النشطة قبل إغلاق السنة.");
        if (d.Key == "classes" && x.Capacity is int capacity && await ExistsAsync(c, t, "SELECT COUNT(*) FROM people.StudentEnrollment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND ClassSectionId=@id AND Status='active' HAVING COUNT(*)>@capacity;", school, id, cancellation, ("@capacity", SqlDbType.Int, capacity)))
            throw new AcademicProblem(409, "السعة أقل من عدد الطلبة المسجلين حاليًا.");
        var dependencies = d.Key switch
        {
            "years" => x.Status == "archived" ? "SELECT (SELECT COUNT(*) FROM core.AcademicTerm WHERE SchoolId=@school AND SchoolYearId=@id AND Status<>'archived')+(SELECT COUNT(*) FROM academic.ClassSection WHERE SchoolId=@school AND SchoolYearId=@id AND Status<>'archived')+(SELECT COUNT(*) FROM people.StudentEnrollment WHERE SchoolId=@school AND SchoolYearId=@id AND Status='active')+(SELECT COUNT(*) FROM academic.TeachingAssignment WHERE SchoolId=@school AND SchoolYearId=@id AND Status='active');" : null,
            "stages" => x.Status == "archived" ? "SELECT (SELECT COUNT(*) FROM academic.GradeLevel WHERE SchoolId=@school AND StageId=@id AND Status<>'archived')+(SELECT COUNT(*) FROM academic.Subject WHERE SchoolId=@school AND StageId=@id AND Status<>'archived');" : x.Status == "inactive" ? "SELECT (SELECT COUNT(*) FROM academic.GradeLevel WHERE SchoolId=@school AND StageId=@id AND Status='active')+(SELECT COUNT(*) FROM academic.Subject WHERE SchoolId=@school AND StageId=@id AND Status='active');" : null,
            "grades" => x.Status is "archived" or "inactive" ? $"SELECT COUNT(*) FROM academic.ClassSection WHERE SchoolId=@school AND GradeLevelId=@id AND Status{(x.Status == "archived" ? "<>'archived'" : "='active'")};" : null,
            "classes" => x.Status is "archived" or "inactive" or "closed" ? "SELECT (SELECT COUNT(*) FROM people.StudentEnrollment WHERE SchoolId=@school AND ClassSectionId=@id AND Status='active')+(SELECT COUNT(*) FROM academic.TeachingAssignment WHERE SchoolId=@school AND ClassSectionId=@id AND Status='active');" : null,
            "terms" => x.Status is "archived" or "closed" ? "SELECT COUNT(*) FROM academic.TeachingAssignment WHERE SchoolId=@school AND TermId=@id AND Status='active';" : null,
            "subjects" => x.Status is "archived" or "inactive" ? "SELECT COUNT(*) FROM academic.TeachingAssignment WHERE SchoolId=@school AND SubjectId=@id AND Status='active';" : null,
            _ => null
        };
        if (dependencies is not null && await ExistsAsync(c, t, dependencies, school, id, cancellation))
            throw new AcademicProblem(409, "توجد سجلات تابعة؛ أنهِ حالتها أو أرشفها أولًا.");
        if (old is not null)
        {
            string? used = d.Key switch
            {
                "grades" when !Equals(old["stageId"], x.StageId) => "SELECT COUNT(*) FROM academic.ClassSection WHERE SchoolId=@school AND GradeLevelId=@id;",
                "subjects" when !Equals(old["stageId"], x.StageId) => "SELECT COUNT(*) FROM academic.TeachingAssignment WHERE SchoolId=@school AND SubjectId=@id;",
                "classes" when !Equals(old["yearId"], x.YearId) || !Equals(old["gradeId"], x.GradeId) => "SELECT (SELECT COUNT(*) FROM people.StudentEnrollment WHERE SchoolId=@school AND ClassSectionId=@id)+(SELECT COUNT(*) FROM academic.TeachingAssignment WHERE SchoolId=@school AND ClassSectionId=@id);",
                "terms" when !Equals(old["yearId"], x.YearId) => "SELECT COUNT(*) FROM academic.TeachingAssignment WHERE SchoolId=@school AND TermId=@id;",
                _ => null
            };
            if (used is not null && await ExistsAsync(c, t, used, school, id, cancellation))
                throw new AcademicProblem(409, "لا يمكن نقل سجل مستخدم إلى مرجع آخر؛ احتفظ بتاريخ العلاقات.");
        }
    }

    public async Task<Guid> SaveAsync(AccountSession actor, Guid school, string section, Guid? recordId, AcademicInput input, CancellationToken cancellation)
    {
        var d = AcademicDefinitions.Get(section);
        Validate(d, input, recordId is null);
        var id = recordId ?? Guid.NewGuid();
        await using var connection = accounts.Connect();
        await connection.OpenAsync(cancellation);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        var organization = await RequireScopeAsync(connection, transaction, actor, school, true, cancellation);
        byte[]? revision = null;
        Dictionary<string, object?>? old = null;
        if (recordId is not null)
        {
            try
            {
                revision = Convert.FromBase64String(input.Revision ?? "");
            }
            catch (FormatException) { throw new AcademicProblem(409, "حدّث السجل قبل الحفظ."); }
            if (revision.Length != 8)
                throw new AcademicProblem(409, "حدّث السجل قبل الحفظ.");
            old = await FindAsync(connection, transaction, d, school, id, cancellation) ?? throw new AcademicProblem(404, "السجل غير موجود في المدرسة المحددة.");
            if ((string)old["status"]! == "archived")
                throw new AcademicProblem(409, "السجل مؤرشف ويُعرض للقراءة فقط.");
            if (!revision.SequenceEqual(Convert.FromBase64String((string)old["revision"]!)))
                throw new AcademicProblem(409, "عُدّل السجل من جلسة أخرى. حدّثه وأعد المحاولة.");
        }
        await ValidateRelationsAsync(connection, transaction, d, school, id, input, old, cancellation);
        var columns = new[] { "Code", "Name", "Status" }.Concat(d.Fields.Select(f => f.Column)).ToArray();
        var keys = new[] { "code", "name", "status" }.Concat(d.Fields.Select(f => f.Key)).ToArray();
        var sql = recordId is null ? $"INSERT {d.Table}({d.Id},SchoolId,{string.Join(',', columns)}) VALUES(@id,@school,{string.Join(',', keys.Select(k => "@" + k))});" : $"UPDATE {d.Table} SET {string.Join(',', columns.Zip(keys, (column, key) => column + "=@" + key))} WHERE SchoolId=@school AND {d.Id}=@id AND RowVersion=@revision;";
        await using var command = Command(connection, transaction, sql, ("@id", SqlDbType.UniqueIdentifier, id), ("@school", SqlDbType.UniqueIdentifier, school), ("@revision", SqlDbType.Timestamp, revision));
        command.Parameters.Add("@code", SqlDbType.NVarChar, d.CodeLength).Value = input.Code.Trim().Normalize(NormalizationForm.FormKC);
        command.Parameters.Add("@name", SqlDbType.NVarChar, d.NameLength).Value = input.Name.Trim();
        command.Parameters.Add("@status", SqlDbType.VarChar, 20).Value = input.Status;
        foreach (var f in d.Fields)
            command.Parameters.Add("@" + f.Key, f.Type).Value = Value(input, f.Key) ?? DBNull.Value;
        if (await command.ExecuteNonQueryAsync(cancellation) != 1)
            throw new AcademicProblem(409, "تغيّر السجل قبل اكتمال الحفظ.");
        await using var audit = Command(connection, transaction, "INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@org,@school,@actor,@action,@entity,@id,'success',@metadata);", ("@org", SqlDbType.UniqueIdentifier, organization), ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@action", SqlDbType.VarChar, "academic." + section + "." + (input.Status == "archived" ? "archive" : recordId is null ? "create" : "update")), ("@entity", SqlDbType.VarChar, d.Table), ("@id", SqlDbType.NVarChar, id.ToString()), ("@metadata", SqlDbType.NVarChar, JsonSerializer.Serialize(new
        {
            code = input.Code.Trim(),
            from = old?["status"],
            to = input.Status
        })));
        await audit.ExecuteNonQueryAsync(cancellation);
        await transaction.CommitAsync(cancellation);
        return id;
    }
}
