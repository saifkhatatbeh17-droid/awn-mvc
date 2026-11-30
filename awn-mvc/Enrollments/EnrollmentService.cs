using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Enrollments;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record EnrollmentInput([Required] Guid? StudentId, [Required] Guid? YearId, [Required] Guid? ClassId,
    [Required] DateOnly? StartDate, DateOnly? EndDate, [Required] string Status, string? Revision, [StringLength(500)] string? Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record EnrollmentTransfer([Required] Guid? ClassId, [Required] DateOnly? StartDate, [Required] string Revision, [Required, StringLength(500)] string Note);
public sealed class EnrollmentProblem(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}
internal sealed record StoredEnrollment(Guid Id, Guid Student, Guid Year, Guid Class, DateOnly Start, DateOnly? End, string Status, byte[] Revision);

public sealed class EnrollmentService(SqlAccountStore accounts)
{
    private static bool Global(AccountSession a) => a.OrganizationId is null && a.SchoolId is null && a.SqlRole is "admin";
    private static SqlCommand Command(SqlConnection c, SqlTransaction? t, string sql, params (string Key, SqlDbType Type, object? Value)[] parameters)
    {
        var cmd = new SqlCommand(sql, c, t);
        foreach (var p in parameters)
            cmd.Parameters.Add(p.Key, p.Type).Value = p.Value ?? DBNull.Value;
        return cmd;
    }
    private static byte[] Version(string? value)
    {
        try
        {
            var b = Convert.FromBase64String(value ?? "");
            if (b.Length == 8)
                return b;
        }
        catch (FormatException) { }
        throw new EnrollmentProblem(409, "حدّث التسجيل قبل الحفظ.");
    }
    private static async Task<Guid> Scope(SqlConnection c, SqlTransaction? t, AccountSession actor, Guid school, bool write, CancellationToken ct, bool reference = false, string? permission = null)
    {
        if (!await SqlPermissionGate.AllowsAsync(c, t, actor, permission ?? (write ? "enrollments.manage" : reference ? "academic.read" : "enrollments.read"), ct))
            throw new EnrollmentProblem(403, "لا تملك صلاحية إدارة التسجيلات.");
        await using var cmd = Command(c, t, """
            SELECT s.OrganizationId FROM core.School s JOIN core.Organization o ON o.OrganizationId=s.OrganizationId
            WHERE s.SchoolId=@school AND s.Status='active' AND o.Status='active'
              AND (@global=1 OR (s.OrganizationId=@org AND (@ownSchool IS NULL OR s.SchoolId=@ownSchool)));
            """, ("@school", SqlDbType.UniqueIdentifier, school), ("@global", SqlDbType.Bit, Global(actor)), ("@org", SqlDbType.UniqueIdentifier, actor.OrganizationId), ("@ownSchool", SqlDbType.UniqueIdentifier, actor.SchoolId));
        if (await cmd.ExecuteScalarAsync(ct) is not Guid org)
            throw new EnrollmentProblem(404, "المدرسة غير متاحة لهذا الحساب.");
        await using var license = Command(c, t, "EXEC core.AssertOrganizationLicense @OrganizationId=@org;", ("@org", SqlDbType.UniqueIdentifier, org));
        await license.ExecuteNonQueryAsync(ct);
        return org;
    }
    private static Dictionary<string, object?> Row(SqlDataReader r)
    {
        var result = new Dictionary<string, object?>();
        for (var i = 0; i < r.FieldCount; i++)
            result[r.GetName(i)] = r.IsDBNull(i) ? null : r.GetValue(i) switch
            {
                byte[] b => Convert.ToBase64String(b),
                DateTime d => DateOnly.FromDateTime(d),
                var v => v
            };
        return result;
    }
    public async Task<object> ListAsync(AccountSession actor, Guid school, Guid? year, string? status, string? search, int offset, int limit, CancellationToken ct)
    {
        if (offset < 0 || limit is < 1 or > 200 || search?.Length > 100 || status is not null && !new[] { "active", "transferred", "withdrawn", "completed", "cancelled" }.Contains(status))
            throw new EnrollmentProblem(400, "خيارات البحث أو الحالة غير صالحة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, actor, school, false, ct);
        const string joins = " FROM people.StudentEnrollment e JOIN people.StudentProfile s ON s.StudentId=e.StudentId JOIN people.Person p ON p.PersonId=s.PersonId JOIN core.SchoolYear y ON y.SchoolYearId=e.SchoolYearId JOIN academic.ClassSection cl ON cl.ClassSectionId=e.ClassSectionId JOIN academic.GradeLevel g ON g.GradeLevelId=cl.GradeLevelId ";
        const string filter = " WHERE e.SchoolId=@school AND (@year IS NULL OR e.SchoolYearId=@year) AND (@status IS NULL OR e.Status=@status) AND (@q IS NULL OR CHARINDEX(@q,CONCAT(p.GivenName,N' ',p.FamilyName,N' ',p.PreferredName,N' ',s.StudentNumber,N' ',cl.Name))>0) ";
        var parameters = new (string, SqlDbType, object?)[] { ("@school", SqlDbType.UniqueIdentifier, school), ("@year", SqlDbType.UniqueIdentifier, year), ("@status", SqlDbType.VarChar, status), ("@q", SqlDbType.NVarChar, string.IsNullOrWhiteSpace(search) ? null : search.Trim()), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Command(c, null, "SELECT COUNT(*)" + joins + filter, parameters);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        await using var cmd = Command(c, null, """
            SELECT e.EnrollmentId AS id,e.StudentId AS studentId,e.SchoolYearId AS yearId,e.ClassSectionId AS classId,
              e.StartDate AS startDate,e.EndDate AS endDate,e.Status AS status,e.RowVersion AS revision,
              COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS studentName,s.StudentNumber AS studentNumber,
              y.Name AS yearName,cl.Name AS className,g.Name AS gradeName
            """ + joins + filter + " ORDER BY e.StartDate DESC,e.EnrollmentId OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", parameters);
        var records = new List<object>();
        await using (var reader = await cmd.ExecuteReaderAsync(ct))
        while (await reader.ReadAsync(ct))
            records.Add(Row(reader));
        return new
        {
            records,
            total,
            offset,
            limit,
            canManage = await SqlPermissionGate.AllowsAsync(c, null, actor, "enrollments.manage", ct)
        };
    }
    public async Task<object> OptionsAsync(AccountSession actor, Guid school, string kind, Guid? year, string? search, int offset, int limit, CancellationToken ct)
    {
        if (offset < 0 || limit is < 1 or > 200 || search?.Length > 100)
            throw new EnrollmentProblem(400, "خيارات البحث غير صالحة.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, actor, school, false, ct, kind is "years" or "classes");
        var (select, from) = kind switch
        {
            "students" => ("s.StudentId AS id,s.StudentNumber AS code,COALESCE(NULLIF(p.PreferredName,N''),CONCAT(p.GivenName,N' ',p.FamilyName)) AS name", "FROM people.StudentProfile s JOIN people.Person p ON p.PersonId=s.PersonId WHERE s.SchoolId=@school AND s.Status='active' AND (@q IS NULL OR CHARINDEX(@q,CONCAT(s.StudentNumber,N' ',p.GivenName,N' ',p.FamilyName,N' ',p.PreferredName))>0)"),
            "years" => ("s.SchoolYearId AS id,s.Code AS code,s.Name AS name,s.StartDate AS startDate,s.EndDate AS endDate", "FROM core.SchoolYear s WHERE s.SchoolId=@school AND s.Status IN ('active','planned') AND (@q IS NULL OR CHARINDEX(@q,CONCAT(s.Code,N' ',s.Name))>0)"),
            "classes" when year is not null => ("s.ClassSectionId AS id,s.Code AS code,CONCAT(g.Name,N' / ',s.Name) AS name,s.Capacity AS capacity,(SELECT COUNT(*) FROM people.StudentEnrollment e WHERE e.SchoolId=s.SchoolId AND e.ClassSectionId=s.ClassSectionId AND e.Status='active') AS activeCount", "FROM academic.ClassSection s JOIN academic.GradeLevel g ON g.GradeLevelId=s.GradeLevelId JOIN academic.Stage st ON st.StageId=g.StageId JOIN core.SchoolYear y ON y.SchoolYearId=s.SchoolYearId WHERE s.SchoolId=@school AND s.SchoolYearId=@year AND s.Status='active' AND g.Status='active' AND st.Status='active' AND y.Status IN ('active','planned') AND (@q IS NULL OR CHARINDEX(@q,CONCAT(s.Code,N' ',s.Name,N' ',g.Name))>0)"),
            _ => throw new EnrollmentProblem(400, "اختر نوع المرجع والسنة الدراسية للشعب.")
        };
        var parameters = new (string, SqlDbType, object?)[] { ("@school", SqlDbType.UniqueIdentifier, school), ("@year", SqlDbType.UniqueIdentifier, year), ("@q", SqlDbType.NVarChar, string.IsNullOrWhiteSpace(search) ? null : search.Trim()), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Command(c, null, "SELECT COUNT(*) " + from, parameters);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        await using var cmd = Command(c, null, "SELECT " + select + " " + from + " ORDER BY code,id OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", parameters);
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
    private static async Task<StoredEnrollment> Find(SqlConnection c, SqlTransaction t, Guid school, Guid id, string revision, CancellationToken ct)
    {
        await using var cmd = Command(c, t, "SELECT StudentId,SchoolYearId,ClassSectionId,StartDate,EndDate,Status,RowVersion FROM people.StudentEnrollment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND EnrollmentId=@id;", ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        if (!await r.ReadAsync(ct))
            throw new EnrollmentProblem(404, "التسجيل غير موجود في المدرسة المحددة.");
        if (!Version(revision).SequenceEqual(r.GetFieldValue<byte[]>(6)))
            throw new EnrollmentProblem(409, "تغيّر التسجيل. حدّث القائمة قبل الحفظ.");
        var record = new StoredEnrollment(id, r.GetGuid(0), r.GetGuid(1), r.GetGuid(2), DateOnly.FromDateTime(r.GetDateTime(3)), r.IsDBNull(4) ? null : DateOnly.FromDateTime(r.GetDateTime(4)), r.GetString(5), r.GetFieldValue<byte[]>(6));
        if (record.Status != "active")
            throw new EnrollmentProblem(409, "التسجيل المغلق محفوظ للقراءة فقط؛ أنشئ تسجيلًا جديدًا عند الحاجة.");
        return record;
    }
    private static async Task ValidateReferences(SqlConnection c, SqlTransaction t, Guid school, Guid student, Guid year, Guid section, DateOnly start, DateOnly? end, bool requireActiveStudent, CancellationToken ct)
    {
        await using (var cmd = Command(c, t, "SELECT Status FROM people.StudentProfile WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND StudentId=@student;", ("@school", SqlDbType.UniqueIdentifier, school), ("@student", SqlDbType.UniqueIdentifier, student)))
        {
            var value = await cmd.ExecuteScalarAsync(ct);
            if (value is not string state)
                throw new EnrollmentProblem(400, "الطالب لا ينتمي إلى المدرسة المحددة.");
            if (requireActiveStudent && state != "active")
                throw new EnrollmentProblem(409, "التسجيل يتطلب ملف طالب نشطًا.");
        }
        await using (var cmd = Command(c, t, "SELECT StartDate,EndDate,Status FROM core.SchoolYear WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND SchoolYearId=@year;", ("@school", SqlDbType.UniqueIdentifier, school), ("@year", SqlDbType.UniqueIdentifier, year)))
        {
            await using var r = await cmd.ExecuteReaderAsync(ct);
            if (!await r.ReadAsync(ct))
                throw new EnrollmentProblem(400, "السنة الدراسية لا تنتمي إلى المدرسة.");
            if (r.GetString(2) is not ("active" or "planned"))
                throw new EnrollmentProblem(409, "السنة مغلقة أو مؤرشفة.");
            if (start < DateOnly.FromDateTime(r.GetDateTime(0)) || start > DateOnly.FromDateTime(r.GetDateTime(1)) || end > DateOnly.FromDateTime(r.GetDateTime(1)) || end < start)
                throw new EnrollmentProblem(400, "تواريخ التسجيل يجب أن تقع ضمن السنة الدراسية وبالترتيب الصحيح.");
        }
        await using (var cmd = Command(c, t, """
            SELECT cl.Status,cl.Capacity,g.Status,st.Status FROM academic.ClassSection cl WITH(UPDLOCK,HOLDLOCK)
            JOIN academic.GradeLevel g WITH(UPDLOCK,HOLDLOCK) ON g.GradeLevelId=cl.GradeLevelId
            JOIN academic.Stage st WITH(UPDLOCK,HOLDLOCK) ON st.StageId=g.StageId
            WHERE cl.SchoolId=@school AND cl.SchoolYearId=@year AND cl.ClassSectionId=@class;
            """, ("@school", SqlDbType.UniqueIdentifier, school), ("@year", SqlDbType.UniqueIdentifier, year), ("@class", SqlDbType.UniqueIdentifier, section)))
        {
            await using var r = await cmd.ExecuteReaderAsync(ct);
            if (!await r.ReadAsync(ct))
                throw new EnrollmentProblem(400, "الشعبة لا تنتمي إلى السنة والمدرسة المحددتين.");
            if (requireActiveStudent && (r.GetString(0) != "active" || r.GetString(2) != "active" || r.GetString(3) != "active"))
                throw new EnrollmentProblem(409, "الشعبة أو الصف أو المرحلة غير نشطة.");
        }
    }
    private static async Task CapacityAndOverlap(SqlConnection c, SqlTransaction t, Guid school, Guid student, Guid year, Guid section, Guid id, DateOnly start, DateOnly? end, bool active, CancellationToken ct)
    {
        if (active)
        {
            await using var cmd = Command(c, t, "SELECT Capacity,(SELECT COUNT(*) FROM people.StudentEnrollment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND ClassSectionId=@class AND Status='active' AND EnrollmentId<>@id) FROM academic.ClassSection WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND ClassSectionId=@class;", ("@school", SqlDbType.UniqueIdentifier, school), ("@class", SqlDbType.UniqueIdentifier, section), ("@id", SqlDbType.UniqueIdentifier, id));
            await using var r = await cmd.ExecuteReaderAsync(ct);
            await r.ReadAsync(ct);
            if (!r.IsDBNull(0) && r.GetInt32(1) >= r.GetInt16(0))
                throw new EnrollmentProblem(409, "اكتملت سعة الشعبة؛ اختر شعبة أخرى أو راجع السعة المعتمدة.");
        }
        if (active)
        {
            await using var room = Command(c, t, "SELECT MIN(ro.Capacity),(SELECT COUNT(*) FROM people.StudentEnrollment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND ClassSectionId=@class AND Status='active' AND EnrollmentId<>@id) FROM academic.TimetableLesson l WITH(UPDLOCK,HOLDLOCK) JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.Room ro WITH(UPDLOCK,HOLDLOCK) ON ro.RoomId=l.RoomId JOIN core.AcademicTerm term ON term.TermId=l.TermId WHERE l.SchoolId=@school AND a.ClassSectionId=@class AND l.Status='active' AND l.EffectiveFrom<=COALESCE(@end,'99991231') AND COALESCE(l.EffectiveTo,term.EndDate)>=@start;", ("@school", SqlDbType.UniqueIdentifier, school), ("@class", SqlDbType.UniqueIdentifier, section), ("@id", SqlDbType.UniqueIdentifier, id), ("@start", SqlDbType.Date, start.ToDateTime(TimeOnly.MinValue)), ("@end", SqlDbType.Date, end?.ToDateTime(TimeOnly.MinValue)));
            await using var reader = await room.ExecuteReaderAsync(ct);
            await reader.ReadAsync(ct);
            if (!reader.IsDBNull(0) && reader.GetInt32(1) >= reader.GetInt16(0))
                throw new EnrollmentProblem(409, "اكتملت سعة قاعة مرتبطة بجدول الشعبة. راجع الجدول أو القاعة قبل التسجيل.");
        }
        await using var duplicate = Command(c, t, """
            SELECT COUNT(*) FROM people.StudentEnrollment WITH(UPDLOCK,HOLDLOCK)
            WHERE SchoolId=@school AND StudentId=@student AND SchoolYearId=@year AND EnrollmentId<>@id AND Status<>'cancelled'
              AND ((@active=1 AND Status='active') OR (StartDate<=COALESCE(@end,'99991231') AND COALESCE(EndDate,'99991231')>=@start));
            """, ("@school", SqlDbType.UniqueIdentifier, school), ("@student", SqlDbType.UniqueIdentifier, student), ("@year", SqlDbType.UniqueIdentifier, year), ("@id", SqlDbType.UniqueIdentifier, id), ("@active", SqlDbType.Bit, active), ("@start", SqlDbType.Date, start.ToDateTime(TimeOnly.MinValue)), ("@end", SqlDbType.Date, end?.ToDateTime(TimeOnly.MinValue)));
        if (Convert.ToInt32(await duplicate.ExecuteScalarAsync(ct)) > 0)
            throw new EnrollmentProblem(409, "يوجد تسجيل نشط أو فترة تسجيل متداخلة للطالب في السنة نفسها.");
    }
    private static async Task<bool> HasHistory(SqlConnection c, SqlTransaction t, Guid school, Guid id, CancellationToken ct)
    {
        await using var cmd = Command(c, t, """
            SELECT (SELECT COUNT(*) FROM attendance.StudentAttendance WHERE SchoolId=@school AND EnrollmentId=@id)
             +(SELECT COUNT(*) FROM learning.Submission WHERE SchoolId=@school AND EnrollmentId=@id)
             +(SELECT COUNT(*) FROM assessment.GradeItem WHERE SchoolId=@school AND EnrollmentId=@id)
             +(SELECT COUNT(*) FROM assessment.PublishedGrade WHERE SchoolId=@school AND EnrollmentId=@id)
             +(SELECT COUNT(*) FROM assessment.ExamAttempt WHERE SchoolId=@school AND EnrollmentId=@id)
             +(SELECT COUNT(*) FROM transport.TransportEnrollment WHERE SchoolId=@school AND StudentEnrollmentId=@id);
            """, ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0;
    }
    private static async Task CheckClosing(SqlConnection c, SqlTransaction t, Guid school, StoredEnrollment old, DateOnly start, DateOnly? end, string status, CancellationToken ct)
    {
        if ((start != old.Start || status == "cancelled") && await HasHistory(c, t, school, old.Id, ct))
            throw new EnrollmentProblem(409, "لا يمكن إلغاء تسجيل مستخدم أو تغيير بدايته؛ توجد بيانات مرتبطة به.");
        if (status != "active")
        {
            await using var cmd = Command(c, t, "SELECT COUNT(*) FROM transport.TransportEnrollment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@school AND StudentEnrollmentId=@id AND Status IN ('active','paused');", ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, old.Id));
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0)
                throw new EnrollmentProblem(409, "أنه اشتراك النقل المرتبط قبل إغلاق التسجيل أو نقل الطالب.");
        }
    }
    private static async Task Audit(SqlConnection c, SqlTransaction t, AccountSession actor, Guid school, Guid org, Guid id, string action, object metadata, CancellationToken ct)
    {
        await using var cmd = Command(c, t, "INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@org,@school,@actor,@action,'people.StudentEnrollment',@id,'success',@metadata);", ("@org", SqlDbType.UniqueIdentifier, org), ("@school", SqlDbType.UniqueIdentifier, school), ("@actor", SqlDbType.UniqueIdentifier, actor.Id), ("@action", SqlDbType.VarChar, "enrollments." + action), ("@id", SqlDbType.NVarChar, id.ToString()), ("@metadata", SqlDbType.NVarChar, JsonSerializer.Serialize(metadata)));
        await cmd.ExecuteNonQueryAsync(ct);
    }
    private static async Task Insert(SqlConnection c, SqlTransaction t, Guid school, Guid id, Guid student, Guid year, Guid section, DateOnly start, CancellationToken ct)
    {
        await using var cmd = Command(c, t, "INSERT people.StudentEnrollment(EnrollmentId,SchoolId,StudentId,SchoolYearId,ClassSectionId,StartDate,Status) VALUES(@id,@school,@student,@year,@class,@start,'active');", ("@id", SqlDbType.UniqueIdentifier, id), ("@school", SqlDbType.UniqueIdentifier, school), ("@student", SqlDbType.UniqueIdentifier, student), ("@year", SqlDbType.UniqueIdentifier, year), ("@class", SqlDbType.UniqueIdentifier, section), ("@start", SqlDbType.Date, start.ToDateTime(TimeOnly.MinValue)));
        await cmd.ExecuteNonQueryAsync(ct);
    }
    /// <summary>
    /// Enrols an active student inside the caller's transaction with exactly the rules SaveAsync applies
    /// (permission, licence, year and class checks, class and room capacity, no overlapping enrolment).
    /// Used when an accepted admission becomes a student.
    /// </summary>
    // permission: what the calling workflow requires. Admissions enrols an accepted applicant under admissions.manage
    // (migration 070); placement changes after that stay with enrollments.manage.
    internal static async Task<Guid> EnrollInTransaction(SqlConnection c, SqlTransaction t, AccountSession actor, Guid school, Guid student, Guid year, Guid section, DateOnly start, string note, CancellationToken ct, string permission = "enrollments.manage")
    {
        var org = await Scope(c, t, actor, school, true, ct, permission: permission);
        await ValidateReferences(c, t, school, student, year, section, start, null, true, ct);
        var target = Guid.NewGuid();
        await CapacityAndOverlap(c, t, school, student, year, section, target, start, null, true, ct);
        await Insert(c, t, school, target, student, year, section, start, ct);
        await Audit(c, t, actor, school, org, target, "create", new { note }, ct);
        return target;
    }
    public async Task<Guid> SaveAsync(AccountSession actor, Guid school, Guid? id, EnrollmentInput x, CancellationToken ct)
    {
        if (x.StudentId is null || x.YearId is null || x.ClassId is null || x.StartDate is null || !new[] { "active", "withdrawn", "completed", "cancelled" }.Contains(x.Status) || id is null && x.Status != "active" || x.Status == "active" && x.EndDate is not null || x.Status != "active" && (x.EndDate is null || string.IsNullOrWhiteSpace(x.Note)))
            throw new EnrollmentProblem(400, "أدخل بيانات التسجيل؛ الإغلاق يحتاج تاريخ نهاية وسببًا، والتسجيل النشط بلا تاريخ نهاية.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var org = await Scope(c, t, actor, school, true, ct);
        StoredEnrollment? old = id is Guid key ? await Find(c, t, school, key, x.Revision ?? "", ct) : null;
        if (old is not null && (old.Student != x.StudentId || old.Year != x.YearId || old.Class != x.ClassId))
            throw new EnrollmentProblem(409, "لا يمكن استبدال الطالب أو السنة أو الشعبة. استخدم نقل الطالب أو أنشئ تسجيلًا جديدًا.");
        await ValidateReferences(c, t, school, x.StudentId.Value, x.YearId.Value, x.ClassId.Value, x.StartDate.Value, x.EndDate, x.Status == "active", ct);
        if (old is not null)
            await CheckClosing(c, t, school, old, x.StartDate.Value, x.EndDate, x.Status, ct);
        var target = id ?? Guid.NewGuid();
        if (x.Status != "cancelled")
            await CapacityAndOverlap(c, t, school, x.StudentId.Value, x.YearId.Value, x.ClassId.Value, target, x.StartDate.Value, x.EndDate, x.Status == "active", ct);
        if (id is null)
            await Insert(c, t, school, target, x.StudentId.Value, x.YearId.Value, x.ClassId.Value, x.StartDate.Value, ct);
        else
        {
            await using var cmd = Command(c, t, "UPDATE people.StudentEnrollment SET StartDate=@start,EndDate=@end,Status=@status WHERE EnrollmentId=@id AND SchoolId=@school;", ("@start", SqlDbType.Date, x.StartDate.Value.ToDateTime(TimeOnly.MinValue)), ("@end", SqlDbType.Date, x.EndDate?.ToDateTime(TimeOnly.MinValue)), ("@status", SqlDbType.VarChar, x.Status), ("@id", SqlDbType.UniqueIdentifier, target), ("@school", SqlDbType.UniqueIdentifier, school));
            await cmd.ExecuteNonQueryAsync(ct);
        }
        await Audit(c, t, actor, school, org, target, id is null ? "create" : x.Status == "active" ? "update" : x.Status, new
        {
            note = x.Note?.Trim()
        }, ct);
        await t.CommitAsync(ct);
        return target;
    }
    public async Task<Guid> TransferAsync(AccountSession actor, Guid school, Guid id, EnrollmentTransfer x, CancellationToken ct)
    {
        if (x.ClassId is null || x.StartDate is null || string.IsNullOrWhiteSpace(x.Note))
            throw new EnrollmentProblem(400, "اختر الشعبة الجديدة وتاريخ النقل وسببه.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var org = await Scope(c, t, actor, school, true, ct);
        var old = await Find(c, t, school, id, x.Revision, ct);
        if (x.ClassId == old.Class || x.StartDate <= old.Start)
            throw new EnrollmentProblem(400, "اختر شعبة مختلفة وتاريخًا يلي بداية التسجيل السابق.");
        await ValidateReferences(c, t, school, old.Student, old.Year, x.ClassId.Value, x.StartDate.Value, null, true, ct);
        var previousEnd = x.StartDate.Value.AddDays(-1);
        await CheckClosing(c, t, school, old, old.Start, previousEnd, "transferred", ct);
        await using (var close = Command(c, t, "UPDATE people.StudentEnrollment SET EndDate=@end,Status='transferred' WHERE SchoolId=@school AND EnrollmentId=@id;", ("@end", SqlDbType.Date, previousEnd.ToDateTime(TimeOnly.MinValue)), ("@school", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id)))
            await close.ExecuteNonQueryAsync(ct);
        var target = Guid.NewGuid();
        await CapacityAndOverlap(c, t, school, old.Student, old.Year, x.ClassId.Value, target, x.StartDate.Value, null, true, ct);
        await Insert(c, t, school, target, old.Student, old.Year, x.ClassId.Value, x.StartDate.Value, ct);
        await Audit(c, t, actor, school, org, id, "transfer.out", new
        {
            nextEnrollmentId = target,
            note = x.Note.Trim()
        }, ct);
        await Audit(c, t, actor, school, org, target, "transfer.in", new
        {
            previousEnrollmentId = id,
            note = x.Note.Trim()
        }, ct);
        await t.CommitAsync(ct);
        return target;
    }
}
