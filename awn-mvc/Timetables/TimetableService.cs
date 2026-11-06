using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Timetables;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ScheduleInput([StringLength(40)] string? Code, [StringLength(120)] string? Name,
 int? SequenceNo, TimeOnly? StartTime, TimeOnly? EndTime, int? Capacity, Guid? BuildingId,
 Guid? AssignmentId, int? DayOfWeek, Guid? PeriodId, Guid? RoomId, DateOnly? EffectiveFrom, DateOnly? EffectiveTo,
 [Required] string Status, string? Revision, [Required, StringLength(500)] string Note);
internal sealed record ScheduleDefinition(string Table, string Id, string Fields, string[] Keys);

public sealed partial class TimetableService(SqlAccountStore accounts)
{
    private static ScheduleDefinition Definition(string kind) => kind switch
    {
        "periods" => new("academic.PeriodDefinition", "PeriodId", "Code AS code,Name AS name,SequenceNo AS sequenceNo,StartTime AS startTime,EndTime AS endTime,Status AS status", ["id", "code", "name", "sequenceNo", "startTime", "endTime", "status"]),
        "rooms" => new("academic.Room", "RoomId", "Code AS code,Name AS name,Capacity AS capacity,BuildingId AS buildingId,Status AS status", ["id", "code", "name", "capacity", "buildingId", "status"]),
        "lessons" => new("academic.TimetableLesson", "TimetableLessonId", "SchoolYearId AS yearId,TermId AS termId,TeachingAssignmentId AS assignmentId,DayOfWeek AS dayOfWeek,PeriodId AS periodId,RoomId AS roomId,EffectiveFrom AS effectiveFrom,EffectiveTo AS effectiveTo,Status AS status", ["id", "yearId", "termId", "assignmentId", "dayOfWeek", "periodId", "roomId", "effectiveFrom", "effectiveTo", "status"]),
        _ => throw new TimetableProblem(404, "قسم الجدول غير معروف.")
    };
    private static SqlCommand Cmd(SqlConnection c, SqlTransaction? t, string sql, params (string, SqlDbType, object?)[] ps)
    {
        var cmd = new SqlCommand(sql, c, t);
        foreach (var (k, type, v) in ps)
            cmd.Parameters.Add(k, type).Value = v ?? DBNull.Value;
        return cmd;
    }
    private static Dictionary<string, object?> Row(SqlDataReader r)
    {
        var row = new Dictionary<string, object?>();
        for (var i = 0; i < r.FieldCount; i++)
            row[r.GetName(i)] = r.IsDBNull(i) ? null : r.GetValue(i) switch
            {
                DateTime d => DateOnly.FromDateTime(d),
                TimeSpan time => TimeOnly.FromTimeSpan(time).ToString("HH:mm:ss"),
                var v => v
            };
        return row;
    }
    private static string Stamp(Dictionary<string, object?> row, ScheduleDefinition d) => Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(d.Keys.Select(k => row[k]).ToArray()))));
    private static bool Global(AccountSession a) => a.OrganizationId is null && a.SchoolId is null && a.SqlRole is "school_admin" or "platform_owner";
    private static async Task<(Guid Org, DateOnly Today)> Scope(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, bool write, bool self, CancellationToken ct)
    {
        if (!self && !await SqlPermissionGate.AllowsAsync(c, t, a, write ? "school.manage" : "academic.read", ct))
            throw new TimetableProblem(403, "لا تملك صلاحية هذا الإجراء على الجدول.");
        if (self && a.SchoolId != school)
            throw new TimetableProblem(403, "لا توجد مدرسة مرتبطة بهذا الحساب.");
        await using var cmd = Cmd(c, t, "SELECT s.OrganizationId,s.TimeZoneId FROM core.School s JOIN core.Organization o ON o.OrganizationId=s.OrganizationId WHERE s.SchoolId=@school AND s.Status='active' AND o.Status='active' AND(@global=1 OR(s.OrganizationId=@org AND(@own IS NULL OR s.SchoolId=@own)));", ("@school", SqlDbType.UniqueIdentifier, school), ("@global", SqlDbType.Bit, !self && Global(a)), ("@org", SqlDbType.UniqueIdentifier, a.OrganizationId), ("@own", SqlDbType.UniqueIdentifier, a.SchoolId));
        Guid org;
        DateOnly today;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (!await r.ReadAsync(ct))
                throw new TimetableProblem(404, "المدرسة غير متاحة.");
            org = r.GetGuid(0);
            try
            {
                today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById(r.GetString(1))));
            }
            catch (TimeZoneNotFoundException) { throw new TimetableProblem(503, "تحقق من المنطقة الزمنية للمدرسة."); }
            catch (InvalidTimeZoneException) { throw new TimetableProblem(503, "إعداد المنطقة الزمنية غير صالح."); }
        }
        await using var license = Cmd(c, t, "EXEC core.AssertOrganizationLicense @OrganizationId=@org;", ("@org", SqlDbType.UniqueIdentifier, org));
        await license.ExecuteNonQueryAsync(ct);
        return (org, today);
    }
    public async Task<object> ListAsync(AccountSession a, Guid school, string kind, int offset, int limit, CancellationToken ct)
    {
        var d = Definition(kind);
        if (offset < 0 || limit is < 1 or > 200)
            throw new TimetableProblem(400, "خيارات عرض السجلات غير صالحة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, false, false, ct);
        await using var count = Cmd(c, null, $"SELECT COUNT(*) FROM {d.Table} WHERE SchoolId=@school;", ("@school", SqlDbType.UniqueIdentifier, school));
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        var extra = kind == "lessons" ? ",CONCAT(COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)),N' / ',su.Name,N' / ',cl.Name,N' / ',t.Name) AS assignmentName,q.Name AS periodName,q.StartTime AS startTime,q.EndTime AS endTime,ro.Name AS roomName" : "";
        var joins = kind == "lessons" ? " JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN people.EmployeeProfile em ON em.EmployeeId=a.EmployeeId JOIN people.Person p ON p.PersonId=em.PersonId JOIN academic.Subject su ON su.SubjectId=a.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=a.ClassSectionId JOIN core.AcademicTerm t ON t.TermId=x.TermId JOIN academic.PeriodDefinition q ON q.PeriodId=x.PeriodId LEFT JOIN academic.Room ro ON ro.RoomId=x.RoomId" : "";
        await using var cmd = Cmd(c, null, $"SELECT x.{d.Id} AS id,x.{d.Fields.Replace(",", ",x.")}" + extra + $" FROM {d.Table} x" + joins + $" WHERE x.SchoolId=@school ORDER BY x.{d.Id} OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ("@school", SqlDbType.UniqueIdentifier, school), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit));
        var rows = new List<object>();
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
            {
                var row = Row(r);
                row["revision"] = Stamp(row, d);
                rows.Add(row);
            }
        return new
        {
            records = rows,
            total,
            offset,
            limit,
            today = scope.Today,
            canManage = await SqlPermissionGate.AllowsAsync(c, null, a, "school.manage", ct)
        };
    }
    public async Task<object> OptionsAsync(AccountSession a, Guid school, string kind, string? search, int offset, int limit, CancellationToken ct)
    {
        if (offset < 0 || limit is < 1 or > 200 || search?.Length > 100)
            throw new TimetableProblem(400, "خيارات البحث غير صالحة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, school, false, false, ct);
        var (select, from) = kind switch
        {
            "buildings" => ("BuildingId AS id,Code AS code,Name AS name", "FROM academic.Building WHERE SchoolId=@school AND Status='active'"),
            "assignments" => ("x.TeachingAssignmentId AS id,su.Code AS code,CONCAT(COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)),N' / ',su.Name,N' / ',cl.Name,N' / ',y.Name,N' / ',t.Name) AS name,t.StartDate AS startDate,t.EndDate AS endDate",
             "FROM academic.TeachingAssignment x JOIN people.EmployeeProfile em ON em.EmployeeId=x.EmployeeId JOIN people.Person p ON p.PersonId=em.PersonId JOIN academic.Subject su ON su.SubjectId=x.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=x.ClassSectionId JOIN core.SchoolYear y ON y.SchoolYearId=x.SchoolYearId JOIN core.AcademicTerm t ON t.TermId=x.TermId WHERE x.SchoolId=@school AND x.Status='active' AND em.EmploymentStatus='active' AND su.Status='active' AND cl.Status='active' AND y.Status IN('active','planned') AND t.Status IN('active','planned') AND(@q IS NULL OR CHARINDEX(@q,CONCAT(p.GivenName,N' ',p.FamilyName,N' ',p.PreferredName,N' ',su.Name,N' ',cl.Name,N' ',y.Name))>0)"),
            _ => throw new TimetableProblem(400, "نوع المرجع غير صالح.")
        };
        var ps = new (string, SqlDbType, object?)[] { ("@school", SqlDbType.UniqueIdentifier, school), ("@q", SqlDbType.NVarChar, string.IsNullOrWhiteSpace(search) ? null : search.Trim()), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Cmd(c, null, "SELECT COUNT(*) " + from, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        await using var cmd = Cmd(c, null, "SELECT " + select + " " + from + " ORDER BY name,id OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps);
        var records = new List<object>();
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
            records.Add(Row(r));
        return new
        {
            records,
            total,
            offset,
            limit
        };
    }
    private static async Task<Dictionary<string, object?>?> Find(SqlConnection c, SqlTransaction t, ScheduleDefinition d, Guid school, Guid id, CancellationToken ct)
    {
        await using var cmd = Cmd(c, t, $"SELECT {d.Id} AS id,{d.Fields} FROM {d.Table} WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND {d.Id}=@id;", ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? Row(r) : null;
    }
    private static async Task<int> Count(SqlConnection c, SqlTransaction t, string sql, Guid school, Guid id, CancellationToken ct)
    {
        await using var cmd = Cmd(c, t, sql, ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
    }
    private static void Validate(string kind, ScheduleInput x, bool create)
    {
        var states = kind == "lessons" ? new[] { "active", "cancelled", "archived" } : new[] { "active", "inactive", "archived" };
        if (!states.Contains(x.Status) || string.IsNullOrWhiteSpace(x.Note) || create && x.Status != "active")
            throw new TimetableProblem(400, "أنشئ سجلًا نشطًا وأدخل سببًا وحالة صحيحة.");
        if (kind != "lessons" && (string.IsNullOrWhiteSpace(x.Code) || string.IsNullOrWhiteSpace(x.Name) || x.Code.Trim().Length > (kind == "periods" ? 30 : 40) || x.Name.Trim().Length > (kind == "periods" ? 80 : 120)))
            throw new TimetableProblem(400, "تحقق من الاسم والرمز وطولهما.");
        if (kind == "periods" && (x.SequenceNo is null or < 1 or > 32767 || x.StartTime is null || x.EndTime is null || x.StartTime >= x.EndTime || x.StartTime.Value.Ticks % TimeSpan.TicksPerSecond != 0 || x.EndTime.Value.Ticks % TimeSpan.TicksPerSecond != 0))
            throw new TimetableProblem(400, "أدخل ترتيبًا موجبًا ووقت بداية يسبق النهاية، بدقة الثانية أو الدقيقة.");
        if (kind == "rooms" && x.Capacity is < 1 or > 32767)
            throw new TimetableProblem(400, "السعة موجبة أو تترك فارغة.");
        if (kind == "lessons" && (x.AssignmentId is null || x.PeriodId is null || x.DayOfWeek is null or < 1 or > 7 || x.EffectiveFrom is null || x.EffectiveTo < x.EffectiveFrom))
            throw new TimetableProblem(400, "اختر الإسناد واليوم ووقت الحصة وفترة صحيحة.");
        if (kind != "lessons" && (x.AssignmentId is not null || x.DayOfWeek is not null || x.PeriodId is not null || x.RoomId is not null || x.EffectiveFrom is not null || x.EffectiveTo is not null) || kind != "rooms" && (x.Capacity is not null || x.BuildingId is not null) || kind != "periods" && (x.SequenceNo is not null || x.StartTime is not null || x.EndTime is not null) || kind == "lessons" && (x.Code is not null || x.Name is not null))
            throw new TimetableProblem(400, "تتضمن البيانات حقولًا لا تخص نوع السجل.");
    }
    public async Task<Guid> SaveAsync(AccountSession a, Guid school, string kind, Guid? id, ScheduleInput x, CancellationToken ct)
    {
        var d = Definition(kind);
        Validate(kind, x, id is null);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, true, false, ct);
        var old = id is Guid key ? await Find(c, t, d, school, key, ct) ?? throw new TimetableProblem(404, "السجل غير موجود في المدرسة.") : null;
        if (old is not null && (x.Revision != Stamp(old, d) || (string)old["status"]! == "archived"))
            throw new TimetableProblem(409, "السجل مؤرشف أو تغيّر. حدّث القائمة قبل الحفظ.");
        var target = id ?? Guid.NewGuid();
        Guid? year = null, term = null;
        if (kind == "lessons")
        {
            if (old is not null && (Guid)old["assignmentId"]! != x.AssignmentId)
                throw new TimetableProblem(409, "الإسناد ثابت بعد إنشاء الحصة. أنشئ حصة مستقلة للإسناد الجديد.");
            var assignment = await Assignment(c, t, school, x.AssignmentId!.Value, x.Status == "active", ct);
            year = assignment.Year;
            term = assignment.Term;
            if (x.EffectiveFrom < assignment.Start || x.EffectiveFrom > assignment.End || x.EffectiveTo > assignment.End)
                throw new TimetableProblem(400, "فترة الحصة يجب أن تقع ضمن الفصل الدراسي.");
            var end = x.EffectiveTo ?? assignment.End;
            var first = x.EffectiveFrom!.Value;
            while (Day(first) != x.DayOfWeek)
                first = first.AddDays(1);
            if (first > end)
                throw new TimetableProblem(400, "الفترة المختارة لا تتضمن اليوم المحدد.");
            var period = await Find(c, t, Definition("periods"), school, x.PeriodId!.Value, ct) ?? throw new TimetableProblem(400, "وقت الحصة لا ينتمي إلى المدرسة.");
            if (x.Status == "active" && (string)period["status"]! != "active")
                throw new TimetableProblem(409, "وقت الحصة غير نشط.");
            if (x.RoomId is Guid roomId)
            {
                var room = await Find(c, t, Definition("rooms"), school, roomId, ct) ?? throw new TimetableProblem(400, "القاعة لا تنتمي إلى المدرسة.");
                if (x.Status == "active" && ((string)room["status"]! != "active" || room["capacity"] is short capacity && capacity < assignment.RequiredCapacity))
                    throw new TimetableProblem(409, "القاعة غير نشطة أو سعتها أقل من سعة الشعبة أو عدد طلابها.");
            }
            if (old is not null)
                await History(c, t, school, target, old, x, ct);
            if (x.Status == "active")
                await Conflicts(c, t, school, target, assignment.Employee, assignment.Class, x, (string)period["startTime"]!, (string)period["endTime"]!, end, ct);
        }
        else
        {
            await using (var unique = Cmd(c, t, $"SELECT COUNT(*) FROM {d.Table} WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND {d.Id}<>@id AND(Code=@code" + (kind == "periods" ? " OR SequenceNo=@sequence" : "") + ");", ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, target), ("@code", SqlDbType.NVarChar, x.Code!.Trim()), ("@sequence", SqlDbType.SmallInt, x.SequenceNo)))
                if (Convert.ToInt32(await unique.ExecuteScalarAsync(ct)) > 0)
                    throw new TimetableProblem(409, "الرمز أو ترتيب الحصة مسجل بالفعل في المدرسة.");
            if (kind == "rooms" && x.BuildingId is Guid building && (old is null || (Guid?)old["buildingId"] != building))
            {
                await using var check = Cmd(c, t, "SELECT COUNT(*) FROM academic.Building WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND BuildingId=@id AND Status='active';", ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, building));
                if (Convert.ToInt32(await check.ExecuteScalarAsync(ct)) != 1)
                    throw new TimetableProblem(400, "المبنى غير متاح في المدرسة.");
            }
            if (old is not null)
            {
                var fk = kind == "periods" ? "PeriodId" : "RoomId";
                if (x.Status != "active" && await Count(c, t, $"SELECT COUNT(*) FROM academic.TimetableLesson WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND {fk}=@id AND Status='active';", school, target, ct) > 0)
                    throw new TimetableProblem(409, "السجل مستخدم في حصص نشطة؛ أغلقها أولًا.");
                if (kind == "periods" && ((string)old["startTime"]! != x.StartTime!.Value.ToString("HH:mm:ss") || (string)old["endTime"]! != x.EndTime!.Value.ToString("HH:mm:ss")) && await Count(c, t, "SELECT COUNT(*) FROM academic.TimetableLesson WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND PeriodId=@id;", school, target, ct) > 0)
                    throw new TimetableProblem(409, "وقت الحصة مستخدم تاريخيًا؛ أنشئ تعريف وقت جديدًا بدل تغيير توقيت السجلات السابقة.");
                if (kind == "rooms" && x.Capacity is int cap)
                {
                    var needed = await Count(c, t, "SELECT COALESCE(MAX(CASE WHEN cl.Capacity>n.Total THEN cl.Capacity ELSE n.Total END),0) FROM academic.TimetableLesson l WITH(UPDLOCK,HOLDLOCK) JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.ClassSection cl ON cl.ClassSectionId=a.ClassSectionId OUTER APPLY(SELECT COUNT(*) Total FROM people.StudentEnrollment e WITH(UPDLOCK,HOLDLOCK) WHERE e.ClassSectionId=cl.ClassSectionId AND e.Status='active') n WHERE l.SchoolId=@school AND l.RoomId=@id AND l.Status='active';", school, target, ct);
                    if (cap < needed)
                        throw new TimetableProblem(409, "السعة الجديدة أقل من متطلبات الشعب المرتبطة بحصص القاعة.");
                }
            }
        }
        var columns = kind switch
        {
            "periods" => "Code,Name,SequenceNo,StartTime,EndTime,Status",
            "rooms" => "Code,Name,Capacity,BuildingId,Status",
            _ => "SchoolYearId,TermId,TeachingAssignmentId,DayOfWeek,PeriodId,RoomId,EffectiveFrom,EffectiveTo,Status"
        };
        var keys = kind switch
        {
            "periods" => new[] { "code", "name", "sequence", "start", "end", "status" },
            "rooms" => new[] { "code", "name", "capacity", "building", "status" },
            _ => new[] { "year", "term", "assignment", "day", "period", "room", "from", "to", "status" }
        };
        var sql = id is null ? $"INSERT {d.Table}({d.Id},SchoolId,{columns}) VALUES(@id,@school," + string.Join(',', keys.Select(k => "@" + k)) + ");" : $"UPDATE {d.Table} SET " + string.Join(',', columns.Split(',').Zip(keys, (column, k) => column + "=@" + k)) + $" WHERE {d.Id}=@id AND SchoolId=@school;";
        await using (var save = Cmd(c, t, sql, ("@id", SqlDbType.UniqueIdentifier, target), ("@school", SqlDbType.UniqueIdentifier, school), ("@code", SqlDbType.NVarChar, x.Code?.Trim()), ("@name", SqlDbType.NVarChar, x.Name?.Trim()), ("@sequence", SqlDbType.SmallInt, x.SequenceNo), ("@start", SqlDbType.Time, x.StartTime?.ToTimeSpan()), ("@end", SqlDbType.Time, x.EndTime?.ToTimeSpan()), ("@capacity", SqlDbType.SmallInt, x.Capacity), ("@building", SqlDbType.UniqueIdentifier, x.BuildingId), ("@year", SqlDbType.UniqueIdentifier, year), ("@term", SqlDbType.UniqueIdentifier, term), ("@assignment", SqlDbType.UniqueIdentifier, x.AssignmentId), ("@day", SqlDbType.TinyInt, x.DayOfWeek), ("@period", SqlDbType.UniqueIdentifier, x.PeriodId), ("@room", SqlDbType.UniqueIdentifier, x.RoomId), ("@from", SqlDbType.Date, x.EffectiveFrom?.ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, x.EffectiveTo?.ToDateTime(TimeOnly.MinValue)), ("@status", SqlDbType.VarChar, x.Status)))
            await save.ExecuteNonQueryAsync(ct);
        await using (var audit = Cmd(c, t, "INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@org,@school,@actor,@action,@entity,@id,'success',@metadata);", ("@org", SqlDbType.UniqueIdentifier, scope.Org), ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, a.Id), ("@action", SqlDbType.VarChar, "timetable." + kind + "." + (id is null ? "create" : "update")), ("@entity", SqlDbType.VarChar, d.Table), ("@id", SqlDbType.NVarChar, target.ToString()), ("@metadata", SqlDbType.NVarChar, JsonSerializer.Serialize(new
        {
            note = x.Note.Trim(),
            before = old
        }))))
            await audit.ExecuteNonQueryAsync(ct);
        await t.CommitAsync(ct);
        return target;
    }
    private static async Task<(Guid Year, Guid Term, Guid Employee, Guid Class, DateOnly Start, DateOnly End, int RequiredCapacity)> Assignment(SqlConnection c, SqlTransaction t, Guid school, Guid id, bool active, CancellationToken ct)
    {
        await using var cmd = Cmd(c, t, """
   SELECT a.SchoolYearId,a.TermId,a.EmployeeId,a.ClassSectionId,t.StartDate,t.EndDate,a.Status,em.EmploymentStatus,cl.Status,t.Status,y.Status,su.Status,g.Status,st.Status,
    CASE WHEN cl.Capacity>n.Total THEN cl.Capacity ELSE n.Total END
   FROM academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) JOIN people.EmployeeProfile em WITH(UPDLOCK,HOLDLOCK) ON em.EmployeeId=a.EmployeeId
   JOIN academic.ClassSection cl WITH(UPDLOCK,HOLDLOCK) ON cl.ClassSectionId=a.ClassSectionId JOIN academic.GradeLevel g ON g.GradeLevelId=cl.GradeLevelId JOIN academic.Stage st ON st.StageId=g.StageId
   JOIN academic.Subject su ON su.SubjectId=a.SubjectId JOIN core.AcademicTerm t WITH(UPDLOCK,HOLDLOCK) ON t.TermId=a.TermId JOIN core.SchoolYear y ON y.SchoolYearId=a.SchoolYearId
   OUTER APPLY(SELECT COUNT(*) Total FROM people.StudentEnrollment e WITH(UPDLOCK,HOLDLOCK) WHERE e.ClassSectionId=cl.ClassSectionId AND e.Status='active') n
   WHERE a.SchoolId=@school AND a.TeachingAssignmentId=@id;
   """, ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        if (!await r.ReadAsync(ct))
            throw new TimetableProblem(400, "الإسناد لا ينتمي إلى المدرسة.");
        if (active && (r.GetString(6) != "active" || r.GetString(7) != "active" || r.GetString(8) != "active" || r.GetString(9) is not ("active" or "planned") || r.GetString(10) is not ("active" or "planned") || r.GetString(11) != "active" || r.GetString(12) != "active" || r.GetString(13) != "active"))
            throw new TimetableProblem(409, "الإسناد أو أحد مراجعه غير نشط أو تقويمه مغلق.");
        return (r.GetGuid(0), r.GetGuid(1), r.GetGuid(2), r.GetGuid(3), DateOnly.FromDateTime(r.GetDateTime(4)), DateOnly.FromDateTime(r.GetDateTime(5)), r.GetInt32(14));
    }
    private static int Day(DateOnly date) => ((int)date.DayOfWeek + 6) % 7 + 1;
    private static async Task History(SqlConnection c, SqlTransaction t, Guid school, Guid id, Dictionary<string, object?> old, ScheduleInput x, CancellationToken ct)
    {
        var histories = await Count(c, t, "SELECT (SELECT COUNT(*) FROM attendance.CoverAssignment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND TimetableLessonId=@id)+(SELECT COUNT(*) FROM attendance.AttendanceSession s JOIN academic.TeachingAssignment a ON a.ClassSectionId=s.ClassSectionId JOIN academic.TimetableLesson l ON l.TeachingAssignmentId=a.TeachingAssignmentId WHERE l.SchoolId=@school AND l.TimetableLessonId=@id AND(s.PeriodId IS NULL OR s.PeriodId=l.PeriodId) AND s.SessionDate BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,'99991231') AND ((DATEDIFF(day,'19000101',s.SessionDate)%7+7)%7+1)=l.DayOfWeek);", school, id, ct);
        if (histories == 0)
            return;
        if (x.Status != "active" || Convert.ToInt32(old["dayOfWeek"]) != x.DayOfWeek || (Guid)old["periodId"]! != x.PeriodId || (Guid?)old["roomId"] != x.RoomId || (DateOnly)old["effectiveFrom"]! != x.EffectiveFrom)
            throw new TimetableProblem(409, "الحصة مرتبطة بسجل حضور أو تغطية. احتفظ بمراجعها وأغلق فترتها ثم أنشئ البديل.");
        if (x.EffectiveTo is DateOnly end)
        {
            await using var cmd = Cmd(c, t, "SELECT (SELECT COUNT(*) FROM attendance.CoverAssignment WHERE SchoolId=@school AND TimetableLessonId=@id AND CoverDate>@end)+(SELECT COUNT(*) FROM attendance.AttendanceSession s JOIN academic.TeachingAssignment a ON a.ClassSectionId=s.ClassSectionId JOIN academic.TimetableLesson l ON l.TeachingAssignmentId=a.TeachingAssignmentId WHERE l.SchoolId=@school AND l.TimetableLessonId=@id AND s.SessionDate>@end AND s.SessionDate BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,'99991231') AND(s.PeriodId IS NULL OR s.PeriodId=l.PeriodId) AND ((DATEDIFF(day,'19000101',s.SessionDate)%7+7)%7+1)=l.DayOfWeek);", ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@end", SqlDbType.Date, end.ToDateTime(TimeOnly.MinValue)));
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0)
                throw new TimetableProblem(409, "نهاية الفترة تستبعد سجل حضور أو تغطية محفوظًا.");
        }
    }
    private static async Task Conflicts(SqlConnection c, SqlTransaction t, Guid school, Guid id, Guid employee, Guid section, ScheduleInput x, string start, string end, DateOnly last, CancellationToken ct)
    {
        await using var cmd = Cmd(c, t, """
   SELECT TOP(20) l.TimetableLessonId,su.Name,cl.Name,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)),q.StartTime,q.EndTime,
    CONVERT(bit,CASE WHEN a.EmployeeId=@employee THEN 1 ELSE 0 END),CONVERT(bit,CASE WHEN a.ClassSectionId=@class THEN 1 ELSE 0 END),CONVERT(bit,CASE WHEN l.RoomId=@room THEN 1 ELSE 0 END)
   FROM academic.TimetableLesson l WITH(UPDLOCK,HOLDLOCK) JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=l.TeachingAssignmentId
   JOIN academic.PeriodDefinition q WITH(UPDLOCK,HOLDLOCK) ON q.PeriodId=l.PeriodId JOIN academic.Subject su ON su.SubjectId=a.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=a.ClassSectionId JOIN people.EmployeeProfile em ON em.EmployeeId=a.EmployeeId JOIN people.Person p ON p.PersonId=em.PersonId
   WHERE l.SchoolId=@school AND l.TimetableLessonId<>@id AND l.Status='active' AND l.DayOfWeek=@day
    AND l.EffectiveFrom<=@to AND COALESCE(l.EffectiveTo,'99991231')>=@from AND q.StartTime<@end AND @start<q.EndTime
    AND(a.EmployeeId=@employee OR a.ClassSectionId=@class OR(@room IS NOT NULL AND l.RoomId=@room));
   """, ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@employee", SqlDbType.UniqueIdentifier, employee), ("@class", SqlDbType.UniqueIdentifier, section), ("@room", SqlDbType.UniqueIdentifier, x.RoomId), ("@day", SqlDbType.TinyInt, x.DayOfWeek), ("@from", SqlDbType.Date, x.EffectiveFrom!.Value.ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, last.ToDateTime(TimeOnly.MinValue)), ("@start", SqlDbType.Time, TimeOnly.Parse(start).ToTimeSpan()), ("@end", SqlDbType.Time, TimeOnly.Parse(end).ToTimeSpan()));
        var conflicts = new List<object>();
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
            conflicts.Add(new
            {
                id = r.GetGuid(0),
                subject = r.GetString(1),
                className = r.GetString(2),
                teacher = r.GetString(3),
                startTime = TimeOnly.FromTimeSpan(r.GetTimeSpan(4)).ToString("HH:mm"),
                endTime = TimeOnly.FromTimeSpan(r.GetTimeSpan(5)).ToString("HH:mm"),
                teacherConflict = r.GetBoolean(6),
                classConflict = r.GetBoolean(7),
                roomConflict = r.GetBoolean(8)
            });
        if (conflicts.Count > 0)
            throw new TimetableProblem(409, "توجد حصص تتعارض مع المعلم أو الشعبة أو القاعة في الوقت والفترة المحددين.", conflicts);
    }
    public async Task<object> TeacherWeekAsync(AccountSession a, Guid? termId, CancellationToken ct)
    {
        if (a.Role != "teacher" || a.SchoolId is not Guid school)
            throw new TimetableProblem(403, "جدول المعلم غير متاح لهذا الحساب.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, false, true, ct);
        if (!await SqlPermissionGate.AllowsAsync(c, null, a, "students.read", ct))
            throw new TimetableProblem(403, "لا تملك صلاحية عرض الجدول.");
        var terms = new List<object>();
        Guid? selected = null;
        string? termName = null, yearName = null;
        DateOnly? termStart = null, termEnd = null;
        await using (var cmd = Cmd(c, null, """
            SELECT DISTINCT t.TermId,t.Name,y.Name AS YearName,t.StartDate,t.EndDate,t.Status
            FROM academic.TeachingAssignment a JOIN people.EmployeeProfile e ON e.EmployeeId=a.EmployeeId AND e.SchoolId=a.SchoolId
            JOIN security.UserAccount u ON u.PersonId=e.PersonId
            JOIN core.AcademicTerm t ON t.TermId=a.TermId AND t.SchoolId=a.SchoolId
            JOIN core.SchoolYear y ON y.SchoolYearId=t.SchoolYearId AND y.SchoolId=t.SchoolId
            WHERE a.SchoolId=@school AND u.UserId=@actor AND a.Status='active' AND e.EmploymentStatus IN('active','on_leave')
            AND t.Status IN('active','planned') AND y.Status IN('active','planned')
            ORDER BY t.Status,t.StartDate,t.TermId;
            """, ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, a.Id)))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
            {
                var id = r.GetGuid(0);
                var begin = DateOnly.FromDateTime(r.GetDateTime(3));
                var end = DateOnly.FromDateTime(r.GetDateTime(4));
                terms.Add(new { id, name = r.GetString(1), yearName = r.GetString(2), startDate = begin, endDate = end });
                if (id == termId || termId is null && selected is null)
                {
                    selected = id; termName = r.GetString(1); yearName = r.GetString(2); termStart = begin; termEnd = end;
                }
            }
        if (termId is not null && selected is null)
            throw new TimetableProblem(404, "الفصل الدراسي غير متاح لهذا المعلم.");
        var periods = new List<Dictionary<string, object?>>();
        var records = new List<Dictionary<string, object?>>();
        var covers = new List<Dictionary<string, object?>>();
        var coverWeekFrom = scope.Today.AddDays(-(int)scope.Today.DayOfWeek);
        var coverWeekTo = coverWeekFrom.AddDays(4);
        if (selected is Guid term)
        {
            // A recurring term plan, evaluated at school today (or the nearest term boundary).
            // Period order comes from the school's definitions, never from a teacher's sparse week.
            var effective = scope.Today < termStart!.Value ? termStart.Value : scope.Today > termEnd!.Value ? termEnd.Value : scope.Today;
            var ps = new (string, SqlDbType, object?)[] { ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, a.Id), ("@term", SqlDbType.UniqueIdentifier, term), ("@date", SqlDbType.Date, effective.ToDateTime(TimeOnly.MinValue)) };
            await using (var cmd = Cmd(c, null, """
                SELECT p.PeriodId AS id,p.Name AS name,p.SequenceNo AS sequenceNo,p.StartTime AS startTime,p.EndTime AS endTime
                FROM academic.PeriodDefinition p WHERE p.SchoolId=@school AND p.Status='active'
                AND EXISTS(SELECT 1 FROM academic.TimetableLesson l WHERE l.SchoolId=p.SchoolId AND l.PeriodId=p.PeriodId AND l.TermId=@term AND l.Status='active')
                ORDER BY p.SequenceNo,p.StartTime,p.PeriodId;
                """, ps))
            await using (var r = await cmd.ExecuteReaderAsync(ct))
                while (await r.ReadAsync(ct)) periods.Add(Row(r));
            await using (var cmd = Cmd(c, null, """
                SELECT l.TimetableLessonId AS id,l.DayOfWeek AS dayOfWeek,l.PeriodId AS periodId,
                    p.StartTime AS startTime,p.EndTime AS endTime,s.Name AS subjectName,cl.Name AS className,ro.Name AS roomName
                FROM academic.TimetableLesson l JOIN academic.TeachingAssignment a ON a.SchoolId=l.SchoolId AND a.TeachingAssignmentId=l.TeachingAssignmentId
                JOIN people.EmployeeProfile e ON e.SchoolId=a.SchoolId AND e.EmployeeId=a.EmployeeId
                JOIN security.UserAccount u ON u.PersonId=e.PersonId
                JOIN academic.PeriodDefinition p ON p.SchoolId=l.SchoolId AND p.PeriodId=l.PeriodId
                JOIN academic.Subject s ON s.SchoolId=a.SchoolId AND s.SubjectId=a.SubjectId
                JOIN academic.ClassSection cl ON cl.SchoolId=a.SchoolId AND cl.ClassSectionId=a.ClassSectionId
                LEFT JOIN academic.Room ro ON ro.SchoolId=l.SchoolId AND ro.RoomId=l.RoomId
                WHERE l.SchoolId=@school AND l.TermId=@term AND u.UserId=@actor AND a.Status='active' AND l.Status='active'
                AND p.Status='active' AND l.DayOfWeek IN(7,1,2,3,4) AND l.EffectiveFrom<=@date AND(l.EffectiveTo IS NULL OR l.EffectiveTo>=@date)
                ORDER BY CASE l.DayOfWeek WHEN 7 THEN 0 ELSE l.DayOfWeek END,p.SequenceNo,l.TimetableLessonId;
                """, ps))
            await using (var r = await cmd.ExecuteReaderAsync(ct))
                while (await r.ReadAsync(ct)) records.Add(Row(r));
            await using (var cmd = Cmd(c, null, """
                SELECT ca.CoverAssignmentId AS id,ca.CoverDate AS date,l.DayOfWeek AS dayOfWeek,l.PeriodId AS periodId,
                    p.StartTime AS startTime,p.EndTime AS endTime,g.Name AS gradeName,cl.Name AS className,ro.Name AS roomName,
                    COALESCE(NULLIF(origP.PreferredName,N''),CONCAT(origP.GivenName,N' ',origP.FamilyName)) AS originalTeacherName,
                    su.Name AS subjectName
                FROM attendance.CoverAssignment ca
                JOIN people.EmployeeProfile substitute ON substitute.SchoolId=ca.SchoolId AND substitute.EmployeeId=ca.SubstituteEmployeeId
                JOIN security.UserAccount u ON u.PersonId=substitute.PersonId
                LEFT JOIN attendance.LeaveRequest leaveRequest ON leaveRequest.SchoolId=ca.SchoolId AND leaveRequest.LeaveRequestId=ca.LeaveRequestId
                JOIN academic.TimetableLesson l ON l.SchoolId=ca.SchoolId AND l.TimetableLessonId=ca.TimetableLessonId
                JOIN academic.TeachingAssignment a ON a.SchoolId=l.SchoolId AND a.TeachingAssignmentId=l.TeachingAssignmentId
                JOIN academic.Subject su ON su.SchoolId=a.SchoolId AND su.SubjectId=a.SubjectId
                JOIN people.EmployeeProfile orig ON orig.SchoolId=a.SchoolId AND orig.EmployeeId=a.EmployeeId
                JOIN people.Person origP ON origP.PersonId=orig.PersonId
                JOIN academic.ClassSection cl ON cl.SchoolId=a.SchoolId AND cl.ClassSectionId=a.ClassSectionId
                JOIN academic.GradeLevel g ON g.SchoolId=cl.SchoolId AND g.GradeLevelId=cl.GradeLevelId
                JOIN academic.PeriodDefinition p ON p.SchoolId=l.SchoolId AND p.PeriodId=l.PeriodId
                JOIN core.AcademicTerm t ON t.SchoolId=l.SchoolId AND t.TermId=l.TermId
                LEFT JOIN academic.Room ro ON ro.SchoolId=l.SchoolId AND ro.RoomId=l.RoomId
                WHERE ca.SchoolId=@school AND u.UserId=@actor AND l.TermId=@term AND ca.Status='active'
                    AND (ca.LeaveRequestId IS NULL OR leaveRequest.Status='approved') AND a.Status='active' AND l.Status='active' AND p.Status='active'
                    AND l.DayOfWeek IN(7,1,2,3,4) AND ca.CoverDate BETWEEN @weekFrom AND @weekTo
                    AND ca.CoverDate BETWEEN t.StartDate AND t.EndDate
                    AND ca.CoverDate BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,t.EndDate)
                ORDER BY ca.CoverDate,p.SequenceNo,ca.CoverAssignmentId;
                """, ps.Concat(new (string, SqlDbType, object?)[] { ("@weekFrom", SqlDbType.Date, coverWeekFrom.ToDateTime(TimeOnly.MinValue)), ("@weekTo", SqlDbType.Date, coverWeekTo.ToDateTime(TimeOnly.MinValue)) }).ToArray()))
            await using (var r = await cmd.ExecuteReaderAsync(ct))
                while (await r.ReadAsync(ct)) covers.Add(Row(r));
        }
        return new { terms, termId = selected, termName, yearName, periods, records, total = records.Count, covers, coverWeekFrom, coverWeekTo };
    }

    public async Task<object> CalendarAsync(AccountSession a, Guid? requestedSchool, DateOnly? requestedFrom, int days, Guid? child, int offset, int limit, CancellationToken ct)
    {
        if (days is < 1 or > 31 || offset < 0 || limit is < 1 or > 200)
            throw new TimetableProblem(400, "اختر مدة من يوم إلى 31 يومًا وحدود عرض صحيحة.");
        var admin = a.Role == "school_admin";
        var school = admin ? requestedSchool ?? a.SchoolId : a.SchoolId;
        if (school is null)
            throw new TimetableProblem(400, "اختر مدرسة متاحة.");
        if (!admin && requestedSchool is not null && requestedSchool != school)
            throw new TimetableProblem(404, "المدرسة غير متاحة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school.Value, false, !admin, ct);
        if (a.Role is "principal" or "supervisor" && !await SqlPermissionGate.AllowsAsync(c, null, a, "school.read", ct) || a.Role == "teacher" && !await SqlPermissionGate.AllowsAsync(c, null, a, "students.read", ct) || a.Role == "parent" && !await SqlPermissionGate.AllowsAsync(c, null, a, "attendance.read", ct))
            throw new TimetableProblem(403, "لا تملك صلاحية عرض الجدول.");
        if (a.Role is not ("school_admin" or "principal" or "supervisor" or "teacher" or "student" or "parent"))
            throw new TimetableProblem(403, "الدور لا يسمح بعرض الجدول.");
        var from = requestedFrom ?? scope.Today;
        if (from.Year < 1900 || from > new DateOnly(9999, 11, 30))
            throw new TimetableProblem(400, "تاريخ البداية خارج النطاق المدعوم.");
        var to = from.AddDays(days - 1);
        const string select = """
   SELECT l.TimetableLessonId AS id,l.DayOfWeek AS dayOfWeek,l.EffectiveFrom AS effectiveFrom,l.EffectiveTo AS effectiveTo,
    q.StartTime AS startTime,q.EndTime AS endTime,su.SubjectId AS subjectId,su.Name AS subjectName,cl.Name AS className,cl.ClassSectionId AS classId,em.EmployeeId AS employeeId,
    COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS teacherName,ro.Name AS roomName,building.Name AS buildingName,y.Name AS yearName,t.Name AS termName,t.StartDate AS termStart,t.EndDate AS termEnd
   FROM academic.TimetableLesson l JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId
   JOIN academic.PeriodDefinition q ON q.PeriodId=l.PeriodId JOIN academic.ClassSection cl ON cl.ClassSectionId=a.ClassSectionId
   JOIN academic.Subject su ON su.SubjectId=a.SubjectId JOIN people.EmployeeProfile em ON em.EmployeeId=a.EmployeeId JOIN people.Person p ON p.PersonId=em.PersonId
   JOIN core.SchoolYear y ON y.SchoolYearId=l.SchoolYearId JOIN core.AcademicTerm t ON t.TermId=l.TermId LEFT JOIN academic.Room ro ON ro.RoomId=l.RoomId LEFT JOIN academic.Building building ON building.BuildingId=ro.BuildingId AND building.SchoolId=l.SchoolId
   WHERE l.SchoolId=@school AND l.Status='active' AND a.Status='active' AND l.EffectiveFrom<=@to AND COALESCE(l.EffectiveTo,t.EndDate)>=@from AND t.StartDate<=@to AND t.EndDate>=@from
   """;
        var member = " AND EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=@actor AND m.SchoolId=@school AND m.MemberType=@role AND m.Status='active' AND m.ValidFrom<=@today AND(m.ValidTo IS NULL OR m.ValidTo>=@today))";
        var roleFilter = a.Role switch
        {
            "teacher" => " AND (EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@actor AND u.PersonId=em.PersonId AND u.Status='active') OR EXISTS(SELECT 1 FROM attendance.CoverAssignment ca JOIN people.EmployeeProfile ce ON ce.EmployeeId=ca.SubstituteEmployeeId JOIN security.UserAccount cu ON cu.PersonId=ce.PersonId WHERE ca.TimetableLessonId=l.TimetableLessonId AND ca.SchoolId=@school AND ca.Status='active' AND ca.CoverDate BETWEEN @from AND @to AND cu.UserId=@actor AND cu.Status='active'))" + member,
            "student" => " AND EXISTS(SELECT 1 FROM people.StudentEnrollment e JOIN people.StudentProfile s ON s.StudentId=e.StudentId JOIN security.UserAccount u ON u.PersonId=s.PersonId WHERE e.SchoolId=@school AND e.ClassSectionId=cl.ClassSectionId AND e.Status<>'cancelled' AND e.StartDate<=@to AND COALESCE(e.EndDate,'99991231')>=@from AND u.UserId=@actor AND u.Status='active')" + member,
            "parent" => " AND EXISTS(SELECT 1 FROM people.StudentEnrollment e JOIN people.StudentGuardian sg ON sg.StudentId=e.StudentId AND sg.SchoolId=e.SchoolId JOIN people.GuardianProfile gp ON gp.GuardianId=sg.GuardianId JOIN security.UserAccount u ON u.PersonId=gp.PersonId WHERE e.SchoolId=@school AND e.ClassSectionId=cl.ClassSectionId AND e.Status<>'cancelled' AND e.StartDate<=@to AND COALESCE(e.EndDate,'99991231')>=@from AND(@child IS NULL OR e.StudentId=@child) AND sg.Status='active' AND sg.CanViewAttendance=1 AND sg.ValidFrom<=@today AND(sg.ValidTo IS NULL OR sg.ValidTo>=@today) AND u.UserId=@actor AND u.Status='active')" + member,
            _ => a.Role == "school_admin" ? "" : member
        };
        var ps = new (string, SqlDbType, object?)[] { ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, a.Id), ("@role", SqlDbType.VarChar, a.Role), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@from", SqlDbType.Date, from.ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, to.ToDateTime(TimeOnly.MinValue)), ("@child", SqlDbType.UniqueIdentifier, child) };
        await using var cmd = Cmd(c, null, select + roleFilter + " ORDER BY q.StartTime,l.TimetableLessonId;", ps);
        var lessons = new List<Dictionary<string, object?>>();
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                lessons.Add(Row(r));
        // Check each occurrence against enrollment dates, rather than granting a whole week after a transfer.
        var ranges = new List<(Guid Class, DateOnly Start, DateOnly? End)>();
        if (a.Role is "student" or "parent")
        {
            var own = a.Role == "student" ? "EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@actor AND u.PersonId=s.PersonId AND u.Status='active')" : "EXISTS(SELECT 1 FROM people.StudentGuardian sg JOIN people.GuardianProfile gp ON gp.GuardianId=sg.GuardianId JOIN security.UserAccount u ON u.PersonId=gp.PersonId WHERE sg.SchoolId=e.SchoolId AND sg.StudentId=e.StudentId AND u.UserId=@actor AND u.Status='active' AND sg.Status='active' AND sg.CanViewAttendance=1 AND sg.ValidFrom<=@today AND(sg.ValidTo IS NULL OR sg.ValidTo>=@today)) AND(@child IS NULL OR e.StudentId=@child)";
            await using var query = Cmd(c, null, "SELECT e.ClassSectionId,e.StartDate,e.EndDate FROM people.StudentEnrollment e JOIN people.StudentProfile s ON s.StudentId=e.StudentId WHERE e.SchoolId=@school AND e.Status<>'cancelled' AND " + own, ps);
            await using var r = await query.ExecuteReaderAsync(ct);
            while (await r.ReadAsync(ct))
                ranges.Add((r.GetGuid(0), DateOnly.FromDateTime(r.GetDateTime(1)), r.IsDBNull(2) ? null : DateOnly.FromDateTime(r.GetDateTime(2))));
        }
        Guid? employeeId = null;
        if (a.Role == "teacher")
        {
            await using var employeeQuery = Cmd(c, null, "SELECT em.EmployeeId FROM people.EmployeeProfile em JOIN security.UserAccount u ON u.PersonId=em.PersonId WHERE em.SchoolId=@school AND u.UserId=@actor;", ps);
            if (await employeeQuery.ExecuteScalarAsync(ct) is Guid employee)
                employeeId = employee;
        }
        var coverage = new Dictionary<(Guid, DateOnly), (Guid Substitute, string Name)>();
        await using (var coverQuery = Cmd(c, null, "SELECT ca.TimetableLessonId,ca.CoverDate,ca.SubstituteEmployeeId,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) FROM attendance.CoverAssignment ca JOIN people.EmployeeProfile em ON em.EmployeeId=ca.SubstituteEmployeeId JOIN people.Person p ON p.PersonId=em.PersonId WHERE ca.SchoolId=@school AND ca.Status='active' AND ca.CoverDate BETWEEN @from AND @to;", ps))
        await using (var cr = await coverQuery.ExecuteReaderAsync(ct))
            while (await cr.ReadAsync(ct))
                coverage[(cr.GetGuid(0), DateOnly.FromDateTime(cr.GetDateTime(1)))] = (cr.GetGuid(2), cr.GetString(3));
        var absences = new HashSet<(Guid Employee, DateOnly Date)>();
        var leaves = new Dictionary<Guid, List<(Guid Id, DateOnly Start, DateOnly End, TimeSpan? From, TimeSpan? To)>>();
        if (a.Role == "principal")
        {
            await using (var query = Cmd(c, null, "SELECT EmployeeId,WorkDate FROM attendance.EmployeeAttendance WHERE SchoolId=@school AND WorkDate BETWEEN @from AND @to AND ShiftCode=N'default' AND StatusCode='absent';", ps))
            await using (var reader = await query.ExecuteReaderAsync(ct))
                while (await reader.ReadAsync(ct))
                    absences.Add((reader.GetGuid(0), DateOnly.FromDateTime(reader.GetDateTime(1))));
            await using (var query = Cmd(c, null, "SELECT EmployeeId,LeaveRequestId,StartDate,EndDate,StartTimeLocal,EndTimeLocal FROM attendance.LeaveRequest WHERE SchoolId=@school AND Status='approved' AND StartDate<=@to AND EndDate>=@from ORDER BY LeaveRequestId;", ps))
            await using (var reader = await query.ExecuteReaderAsync(ct))
                while (await reader.ReadAsync(ct))
                {
                    var employee = reader.GetGuid(0);
                    if (!leaves.TryGetValue(employee, out var entries))
                        leaves[employee] = entries = [];
                    entries.Add((reader.GetGuid(1), DateOnly.FromDateTime(reader.GetDateTime(2)), DateOnly.FromDateTime(reader.GetDateTime(3)),
                        reader.IsDBNull(4) ? null : reader.GetTimeSpan(4), reader.IsDBNull(5) ? null : reader.GetTimeSpan(5)));
                }
        }
        var events = new List<object>();
        for (var day = from; day <= to; day = day.AddDays(1))
            foreach (var l in lessons)
            {
                if (Convert.ToInt32(l["dayOfWeek"]) != Day(day) || day < (DateOnly)l["effectiveFrom"]! || day > (DateOnly?)l["effectiveTo"] || day < (DateOnly)l["termStart"]! || day > (DateOnly)l["termEnd"]!)
                    continue;
                if (a.Role is "student" or "parent" && !ranges.Any(n => n.Class == (Guid)l["classId"]! && day >= n.Start && (n.End is null || day <= n.End)))
                    continue;
                var hasCover = coverage.TryGetValue(((Guid)l["id"]!, day), out var cover);
                if (a.Role == "teacher" && (Guid)l["employeeId"]! != employeeId && (!hasCover || cover.Substitute != employeeId))
                    continue;
                var originalEmployee = (Guid)l["employeeId"]!;
                Guid? leaveId = null;
                if (leaves.TryGetValue(originalEmployee, out var entries))
                {
                    var startTime = TimeSpan.Parse((string)l["startTime"]!);
                    var endTime = TimeSpan.Parse((string)l["endTime"]!);
                    leaveId = entries.Where(entry => day >= entry.Start && day <= entry.End &&
                        (entry.From is null || entry.From < endTime && startTime < entry.To))
                        .Select(entry => (Guid?)entry.Id).FirstOrDefault();
                }
                var absent = absences.Contains((originalEmployee, day));
                events.Add(new
                {
                    id = l["id"],
                    date = day,
                    startTime = l["startTime"],
                    endTime = l["endTime"],
                    subjectName = l["subjectName"],
                    className = l["className"],
                    teacherName = hasCover ? cover.Name : l["teacherName"],
                    isCover = hasCover,
                    originalTeacherName = (a.Role == "principal" || (a.Role == "teacher" && hasCover)) ? l["teacherName"] : null,
                    employeeId = a.Role == "principal" ? l["employeeId"] : null,
                    subjectId = a.Role == "principal" ? l["subjectId"] : null,
                    classId = a.Role == "principal" ? l["classId"] : null,
                    absenceStatus = absent ? "absent" : leaveId.HasValue ? "leave" : null,
                    leaveId,
                    roomName = l["roomName"],
                    buildingName = l["buildingName"],
                    yearName = l["yearName"],
                    termName = l["termName"]
                });
            }
        return new
        {
            records = events.Skip(offset).Take(limit),
            total = events.Count,
            offset,
            limit,
            from,
            to,
            today = scope.Today
        };
    }
}
