using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.Planning;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Leaves;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record LeaveInput([Required] string LeaveType, DateOnly StartDate, DateOnly EndDate, TimeOnly? StartTime, TimeOnly? EndTime, [Required, StringLength(2000)] string Reason, Guid? FileId);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record LeaveDecisionInput([Required] string Action, [Required] string Revision, [Required, StringLength(1000)] string Note, decimal? DaysUsed = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CoverInput(Guid? LeaveId, Guid LessonId, Guid SubstituteId, DateOnly Date, [Required, StringLength(1000)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CoverDecisionInput([Required, StringLength(1000)] string Note);
public sealed partial class LeaveService(SqlAccountStore accounts)
{
    // Requests that need a decision come first, wherever they fall in the history.
    private const string Phase = "CASE WHEN l.Status='submitted' AND l.ReviewRoleCode='admin' THEN 'waiting' WHEN l.Status='submitted' THEN 'principal' WHEN l.Status='approved' AND l.EndDate>=@today THEN 'current' ELSE 'past' END";
    private const string ReviewOrder = "CASE ph.Phase WHEN 'waiting' THEN 0 WHEN 'principal' THEN 1 WHEN 'current' THEN 2 ELSE 3 END,CASE WHEN ph.Phase<>'past' THEN l.StartDate END,l.StartDate DESC,l.LeaveRequestId";
    // The same balance ApplyUsage draws from when the request is approved.
    private const string Balance = "CASE WHEN l.Status='submitted' AND l.LeaveTypeCode<>'departure' THEN (SELECT TOP(1) en.EntitledDays-COALESCE((SELECT SUM(us.DaysUsed) FROM attendance.LeaveUsage us WHERE us.LeaveEntitlementId=en.LeaveEntitlementId),0) FROM attendance.LeaveEntitlement en WHERE en.SchoolId=l.SchoolId AND en.EmployeeId=l.EmployeeId AND en.LeaveTypeCode=l.LeaveTypeCode AND en.PeriodStart<=l.EndDate AND en.PeriodEnd>=l.StartDate ORDER BY en.PeriodStart) END";
    public async Task<object> ListAsync(AccountSession a, Guid? requested, int offset, int limit, CancellationToken ct, bool ownOnly = false)
    {
        Paging(offset, limit);
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var manage = !ownOnly && await awn_mvc.AccountManagement.SqlPermissionGate.AllowsAsync(c, null, a, "leave.decide", ct);
        if (manage && a.Role is not ("principal" or "admin"))
            throw new OperationProblem(403, "مراجعة الإجازات من صلاحية مدير المدرسة أو الأدمن.");
        var scope = await Scope(c, null, a, school, manage ? "leave.decide" : "leave.request", ct);
        Guid? employee = manage ? null : await Employee(c, null, a, school, ct);
        var sql = "FROM attendance.LeaveRequest l JOIN people.EmployeeProfile e ON e.EmployeeId=l.EmployeeId JOIN people.Person p ON p.PersonId=e.PersonId OUTER APPLY(SELECT TOP(1) ld.Note,ld.OccurredAtUtc,ld.ActorUserId FROM attendance.LeaveDecision ld WHERE ld.SchoolId=l.SchoolId AND ld.LeaveRequestId=l.LeaveRequestId ORDER BY ld.OccurredAtUtc DESC,ld.LeaveDecisionId DESC) decision LEFT JOIN security.UserAccount reviewer ON reviewer.UserId=decision.ActorUserId LEFT JOIN people.Person rp ON rp.PersonId=reviewer.PersonId CROSS APPLY(SELECT " + Phase + " AS Phase) ph WHERE l.SchoolId=@s AND(@e IS NULL OR l.EmployeeId=@e)";
        if(manage && a.Role == "principal") sql += " AND l.ReviewRoleCode='principal'";
        var ps = new (string, SqlDbType, object?)[] { ("@actor", SqlDbType.UniqueIdentifier, a.Id), ("@s", SqlDbType.UniqueIdentifier, school), ("@e", SqlDbType.UniqueIdentifier, employee), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Command(c, null, "SELECT COUNT(*) " + sql, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        var records = new List<object>();
        await using (var cmd = Command(c, null, "SELECT CONVERT(bit,CASE WHEN EXISTS(SELECT 1 FROM security.UserAccount own WHERE own.PersonId=e.PersonId AND own.UserId=@actor) THEN 1 ELSE 0 END) AS isOwn,l.LeaveRequestId AS id,l.EmployeeId AS employeeId,CONCAT(p.GivenName,N' ',p.FamilyName) AS employeeName,l.LeaveTypeCode AS leaveType,l.StartDate AS startDate,l.EndDate AS endDate,l.StartTimeLocal AS startTime,l.EndTimeLocal AS endTime,l.Status AS status,l.ReviewRoleCode AS reviewRole,l.Reason AS reason,l.AttachmentFileObjectId AS fileId,l.RowVersion AS revision,l.SubmittedAtUtc AS submittedAt,decision.Note AS decisionNote,CONVERT(varchar(33),decision.OccurredAtUtc,126)+'Z' AS decidedAt,COALESCE(NULLIF(CONCAT(rp.GivenName,N' ',rp.FamilyName),N' '),reviewer.Username) AS reviewerName,ph.Phase AS phase," + Balance + " AS balanceDays " + sql + " ORDER BY " + (manage ? ReviewOrder : "l.SubmittedAtUtc DESC,l.LeaveRequestId") + " OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
                records.Add(Row(r));
        return new
        {
            records,
            total,
            today = scope.Today,
            offset,
            limit
        };
    }
    public async Task<object> CreateAsync(AccountSession a, Guid? requested, LeaveInput x, CancellationToken ct)
    {
        Text(x.Reason, 2000, "سبب الطلب");
        if (x.LeaveType is not ("annual" or "sick" or "personal" or "unpaid" or "departure") || x.EndDate < x.StartDate || x.EndDate.DayNumber - x.StartDate.DayNumber > 366 || x.StartDate.Year < 1900)
            throw new OperationProblem(400, "نوع الإجازة أو تواريخها غير صالحة.");
        if (x.LeaveType == "departure" && (x.StartDate != x.EndDate || x.StartTime is null || x.EndTime is null || x.EndTime <= x.StartTime) || x.LeaveType != "departure" && (x.StartTime is not null || x.EndTime is not null))
            throw new OperationProblem(400, "المغادرة تتطلب يومًا واحدًا ووقتي بداية ونهاية صحيحين.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "leave.request", ct);
        var employee = await Employee(c, t, a, school, ct);
        if (x.FileId is Guid file)
            await PlanningService.FileOwner(c, t, a, school, file, ct);
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@e", SqlDbType.UniqueIdentifier, employee), ("@from", SqlDbType.Date, x.StartDate.ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, x.EndDate.ToDateTime(TimeOnly.MinValue)), ("@start", SqlDbType.Time, x.StartTime?.ToTimeSpan()), ("@end", SqlDbType.Time, x.EndTime?.ToTimeSpan()) };
        await using (var cmd = Command(c, t, "SELECT COUNT(*) FROM attendance.LeaveRequest WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND EmployeeId=@e AND Status IN('submitted','approved') AND StartDate<=@to AND EndDate>=@from AND(@start IS NULL OR StartTimeLocal IS NULL OR(StartTimeLocal<@end AND @start<EndTimeLocal));", ps))
            if (Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0)
                throw new OperationProblem(409, "يوجد طلب إجازة أو مغادرة متداخل لهذا الموظف.");
        var id = Guid.NewGuid();
        await using (var cmd = Command(c, t, "INSERT attendance.LeaveRequest(LeaveRequestId,SchoolId,EmployeeId,LeaveTypeCode,StartDate,EndDate,StartTimeLocal,EndTimeLocal,Reason,AttachmentFileObjectId,ReviewRoleCode) VALUES(@id,@s,@e,@type,@from,@to,@start,@end,@reason,@file,@reviewRole);", ps.Concat(new (string, SqlDbType, object?)[] { ("@id", SqlDbType.UniqueIdentifier, id), ("@type", SqlDbType.VarChar, x.LeaveType), ("@reviewRole", SqlDbType.VarChar, a.Role == "principal" ? "admin" : "principal"), ("@reason", SqlDbType.NVarChar, x.Reason.Trim()), ("@file", SqlDbType.UniqueIdentifier, x.FileId) }).ToArray()))
            await cmd.ExecuteNonQueryAsync(ct);
        await NotifyLeave(c,t,a,school,id,scope.Today,"submitted",ct);
        await Audit(c, t, a, school, scope.Org, "leave.create", "attendance.LeaveRequest", id, new
        {
            x.LeaveType,
            x.StartDate,
            x.EndDate
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
    private static async Task<Dictionary<string, object?>> Find(SqlConnection c, SqlTransaction t, Guid school, Guid id, CancellationToken ct)
    {
        await using var cmd = Command(c, t, "SELECT LeaveRequestId AS id,EmployeeId AS employeeId,LeaveTypeCode AS leaveType,StartDate AS startDate,EndDate AS endDate,Status AS status,ReviewRoleCode AS reviewRole,RowVersion AS revision FROM attendance.LeaveRequest WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND LeaveRequestId=@id;", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? Row(r) : throw new OperationProblem(404, "طلب الإجازة غير متاح.");
    }
    public async Task<object> DecideAsync(AccountSession a, Guid? requested, Guid id, LeaveDecisionInput x, CancellationToken ct)
    {
        Text(x.Note, 1000, "سبب القرار");
        if (x.Action is not ("approved" or "rejected" or "cancelled" or "withdrawn"))
            throw new OperationProblem(400, "القرار غير صالح.");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, x.Action == "withdrawn" ? "leave.request" : "leave.decide", ct);
        var old = await Find(c, t, school, id, ct);
        Revision((string)old["revision"]!, x.Revision);
        var status = (string)old["status"]!;
        if (x.Action == "withdrawn")
        {
            if (status != "submitted" || await Employee(c, t, a, school, ct) != (Guid)old["employeeId"]!)
                throw new OperationProblem(409, "يمكن سحب طلبك المرسل فقط.");
        }
        else
        {
            if ((string)old["reviewRole"]! is "admin" && a.Role != "admin")
                throw new OperationProblem(403, "طلب المدير يراجع من الأدمن فقط.");
            if (a.Role is not ("principal" or "admin"))
                throw new OperationProblem(403, "القرار من صلاحية إدارة المدرسة أو النظام.");
            await using var self = Command(c, t, "SELECT COUNT(*) FROM people.EmployeeProfile e JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE e.EmployeeId=@e AND u.UserId=@u;", ("@e", SqlDbType.UniqueIdentifier, old["employeeId"]), ("@u", SqlDbType.UniqueIdentifier, a.Id));
            if (Convert.ToInt32(await self.ExecuteScalarAsync(ct)) > 0)
                throw new OperationProblem(403, "لا يمكنك اتخاذ قرار في طلبك الشخصي.");
            if (x.Action == "cancelled" ? status != "approved" : status != "submitted")
                throw new OperationProblem(409, "حالة الطلب لا تسمح بهذا القرار.");
        }
        if (x.Action == "cancelled")
        {
            await using (var cmd = Command(c, t, "UPDATE attendance.CoverAssignment SET Status='cancelled',Reason=@note WHERE SchoolId=@s AND LeaveRequestId=@id AND Status='active'; DELETE attendance.LeaveUsage WHERE SchoolId=@s AND LeaveRequestId=@id;", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@note", SqlDbType.NVarChar, x.Note.Trim())))
                await cmd.ExecuteNonQueryAsync(ct);
        }
        await using (var cmd = Command(c, t, "UPDATE attendance.LeaveRequest SET Status=@status WHERE LeaveRequestId=@id;", ("@status", SqlDbType.VarChar, x.Action), ("@id", SqlDbType.UniqueIdentifier, id)))
            await cmd.ExecuteNonQueryAsync(ct);
        if (x.Action == "approved")
            await ApplyUsage(c, t, school, id, old, x.DaysUsed, ct);
        if (x.Action != "withdrawn")
            await using (var cmd = Command(c, t, "INSERT attendance.LeaveDecision(SchoolId,LeaveRequestId,ActorUserId,Decision,Note) VALUES(@s,@id,@u,@status,@note);", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@status", SqlDbType.VarChar, x.Action), ("@note", SqlDbType.NVarChar, x.Note.Trim())))
                await cmd.ExecuteNonQueryAsync(ct);
        if(x.Action!="withdrawn") await NotifyLeave(c,t,a,school,id,scope.Today,x.Action,ct);
        await Audit(c, t, a, school, scope.Org, "leave." + x.Action, "attendance.LeaveRequest", id, new
        {
            note = x.Note,
            previous = status,
            daysUsed = x.DaysUsed
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id,
            status = x.Action
        };
    }
    private static async Task<Dictionary<string, object?>> CoverLesson(SqlConnection c, SqlTransaction? t, Guid school, Guid? leave, Guid lesson, DateOnly date, CancellationToken ct)
    {
        await using var cmd = Command(c, t, "SELECT a.EmployeeId AS employeeId,p.StartTime AS startTime,p.EndTime AS endTime,l.DayOfWeek AS dayOfWeek FROM academic.TeachingAssignment a JOIN academic.TimetableLesson l ON l.TeachingAssignmentId=a.TeachingAssignmentId JOIN academic.PeriodDefinition p ON p.PeriodId=l.PeriodId JOIN core.AcademicTerm term ON term.TermId=l.TermId WHERE a.SchoolId=@s AND l.TimetableLessonId=@l AND l.Status='active' AND a.Status='active' AND @d BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,term.EndDate) AND @d BETWEEN term.StartDate AND term.EndDate AND l.DayOfWeek=@day AND ((@r IS NULL AND EXISTS(SELECT 1 FROM attendance.EmployeeAttendance ea WHERE ea.SchoolId=a.SchoolId AND ea.EmployeeId=a.EmployeeId AND ea.WorkDate=@d AND ea.ShiftCode=N'default' AND ea.StatusCode='absent')) OR EXISTS(SELECT 1 FROM attendance.LeaveRequest r WHERE r.SchoolId=a.SchoolId AND r.EmployeeId=a.EmployeeId AND r.LeaveRequestId=@r AND r.Status='approved' AND @d BETWEEN r.StartDate AND r.EndDate AND(r.StartTimeLocal IS NULL OR(r.StartTimeLocal<p.EndTime AND p.StartTime<r.EndTimeLocal))));", ("@s", SqlDbType.UniqueIdentifier, school), ("@r", SqlDbType.UniqueIdentifier, leave), ("@l", SqlDbType.UniqueIdentifier, lesson), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue)), ("@day", SqlDbType.TinyInt, ((int)date.DayOfWeek + 6) % 7 + 1));
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? Row(reader) : throw new OperationProblem(409, "لا يوجد غياب مسجل أو إجازة معتمدة تغطي هذه الحصة.");
    }
    private static async Task<List<object>> Candidates(SqlConnection c, SqlTransaction? t, Guid school, Dictionary<string, object?> lesson, DateOnly date, CancellationToken ct)
    {
        // Serialize writers through the same school resource. Database triggers are a second guard.
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@e", SqlDbType.UniqueIdentifier, lesson["employeeId"]), ("@d", SqlDbType.Date, date.ToDateTime(TimeOnly.MinValue)), ("@day", SqlDbType.TinyInt, lesson["dayOfWeek"]), ("@start", SqlDbType.Time, TimeOnly.Parse((string)lesson["startTime"]!).ToTimeSpan()), ("@end", SqlDbType.Time, TimeOnly.Parse((string)lesson["endTime"]!).ToTimeSpan()) };
        const string query = """
   SELECT e.EmployeeId AS id,CONCAT(p.GivenName,N' ',p.FamilyName) AS name,
   CONVERT(bit,CASE WHEN EXISTS(SELECT 1 FROM attendance.LeaveRequest r WHERE r.SchoolId=@s AND r.EmployeeId=e.EmployeeId AND r.Status='approved' AND @d BETWEEN r.StartDate AND r.EndDate AND(r.StartTimeLocal IS NULL OR(r.StartTimeLocal<@end AND @start<r.EndTimeLocal))) OR EXISTS(SELECT 1 FROM attendance.EmployeeAttendance ea WHERE ea.SchoolId=@s AND ea.EmployeeId=e.EmployeeId AND ea.WorkDate=@d AND ea.ShiftCode=N'default' AND ea.StatusCode='absent') THEN 1 ELSE 0 END) AS onLeave,
   CONVERT(bit,CASE WHEN EXISTS(SELECT 1 FROM academic.TimetableLesson l JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.PeriodDefinition pd ON pd.PeriodId=l.PeriodId WHERE l.SchoolId=@s AND a.EmployeeId=e.EmployeeId AND l.Status='active' AND a.Status='active' AND l.DayOfWeek=@day AND @d BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,'99991231') AND pd.StartTime<@end AND @start<pd.EndTime) THEN 1 ELSE 0 END) AS hasLesson,
   CONVERT(bit,CASE WHEN EXISTS(SELECT 1 FROM attendance.CoverAssignment ca JOIN academic.TimetableLesson l ON l.TimetableLessonId=ca.TimetableLessonId JOIN academic.PeriodDefinition pd ON pd.PeriodId=l.PeriodId WHERE ca.SchoolId=@s AND ca.SubstituteEmployeeId=e.EmployeeId AND ca.CoverDate=@d AND ca.Status='active' AND pd.StartTime<@end AND @start<pd.EndTime) THEN 1 ELSE 0 END) AS hasCover
   FROM people.EmployeeProfile e JOIN people.Person p ON p.PersonId=e.PersonId WHERE e.SchoolId=@s AND e.EmploymentStatus='active' AND e.EmployeeId<>@e
   AND EXISTS(SELECT 1 FROM academic.TeachingAssignment a WHERE a.SchoolId=@s AND a.EmployeeId=e.EmployeeId AND a.Status='active') ORDER BY e.EmployeeNumber;
   """;
        var records = new List<object>();
        await using var cmd = Command(c, t, query, ps);
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
            records.Add(Row(r));
        return records;
    }
    public async Task<object> CandidatesAsync(AccountSession a, Guid? requested, Guid? leave, Guid lesson, DateOnly date, CancellationToken ct)
    {
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, school, "cover.manage", ct);
        var row = await CoverLesson(c, null, school, leave, lesson, date, ct);
        return new
        {
            records = await Candidates(c, null, school, row, date, ct)
        };
    }
    public async Task<object> CoversAsync(AccountSession a, Guid? requested, int offset, int limit, CancellationToken ct)
    {
        Paging(offset, limit);
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Scope(c, null, a, school, a.Role == "teacher" ? "attendance.read" : "cover.manage", ct);
        Guid? employee = a.Role == "teacher" ? await Employee(c, null, a, school, ct) : null;
        var sql = "FROM attendance.CoverAssignment ca JOIN academic.TimetableLesson l ON l.TimetableLessonId=ca.TimetableLessonId JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN people.EmployeeProfile em ON em.EmployeeId=ca.SubstituteEmployeeId JOIN people.Person p ON p.PersonId=em.PersonId WHERE ca.SchoolId=@s AND(@e IS NULL OR ca.SubstituteEmployeeId=@e OR ta.EmployeeId=@e)";
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@e", SqlDbType.UniqueIdentifier, employee), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Command(c, null, "SELECT COUNT(*) " + sql, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(ct));
        var records = new List<object>();
        await using (var cmd = Command(c, null, "SELECT ca.CoverAssignmentId AS id,ca.LeaveRequestId AS leaveId,ca.TimetableLessonId AS lessonId,ca.CoverDate AS date,ca.Status AS status,ca.SubstituteEmployeeId AS substituteId,CONCAT(p.GivenName,N' ',p.FamilyName) AS substituteName,su.Name AS subjectName,cl.Name AS className " + sql + " ORDER BY ca.CoverDate DESC,ca.CoverAssignmentId OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(ct))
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
    public async Task<object> CoverAsync(AccountSession a, Guid? requested, CoverInput x, CancellationToken ct)
    {
        Text(x.Note, 1000, "سبب التكليف");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "cover.manage", ct);
        await using (var gate = Command(c, t, "DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000;IF @r<0 THROW 52562,'Coverage busy',1;", ("@resource", SqlDbType.NVarChar, "Awn.Cover." + school)))
            await gate.ExecuteNonQueryAsync(ct);
        var lesson = await CoverLesson(c, t, school, x.LeaveId, x.LessonId, x.Date, ct);
        var candidates = await Candidates(c, t, school, lesson, x.Date, ct);
        var candidate = candidates.Cast<Dictionary<string, object?>>().FirstOrDefault(r => (Guid)r["id"]! == x.SubstituteId);
        if (candidate is null)
            throw new OperationProblem(400, "المعلم البديل غير متاح.");
        if ((bool)candidate["onLeave"]!)
            throw new OperationProblem(409, "المعلم البديل غائب أو لديه إجازة متعارضة.");
        if ((bool)candidate["hasLesson"]!)
            throw new OperationProblem(409, "للمعلم البديل حصة متعارضة.");
        if ((bool)candidate["hasCover"]!)
            throw new OperationProblem(409, "للمعلم البديل تكليف تغطية متعارض.");
        var id = Guid.NewGuid();
        await using (var cmd = Command(c, t, "INSERT attendance.CoverAssignment(CoverAssignmentId,SchoolId,LeaveRequestId,TimetableLessonId,SubstituteEmployeeId,CoverDate,Reason,AssignedByUserId) VALUES(@id,@s,@leave,@lesson,@sub,@d,@note,@u);", ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@leave", SqlDbType.UniqueIdentifier, x.LeaveId), ("@lesson", SqlDbType.UniqueIdentifier, x.LessonId), ("@sub", SqlDbType.UniqueIdentifier, x.SubstituteId), ("@d", SqlDbType.Date, x.Date.ToDateTime(TimeOnly.MinValue)), ("@note", SqlDbType.NVarChar, x.Note.Trim()), ("@u", SqlDbType.UniqueIdentifier, a.Id)))
            await cmd.ExecuteNonQueryAsync(ct);
        await using (var notice = Command(c, t, """
            INSERT learning.Notification(SchoolId,RecipientUserId,Title,Body)
            SELECT DISTINCT ca.SchoolId,u.UserId,N'تكليف حصة إشغال',
                CONCAT(su.Name,N' · ',cl.Name,N' · ',CONVERT(nvarchar(10),ca.CoverDate,23),N' · ',CONVERT(nvarchar(5),p.StartTime,108),N'–',CONVERT(nvarchar(5),p.EndTime,108),N'. راجع جدولك الدراسي.')
            FROM attendance.CoverAssignment ca
            JOIN academic.TimetableLesson l ON l.TimetableLessonId=ca.TimetableLessonId
            JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId
            JOIN academic.Subject su ON su.SubjectId=a.SubjectId
            JOIN academic.ClassSection cl ON cl.ClassSectionId=a.ClassSectionId
            JOIN academic.PeriodDefinition p ON p.PeriodId=l.PeriodId
            JOIN people.EmployeeProfile e ON e.SchoolId=ca.SchoolId AND e.EmployeeId=ca.SubstituteEmployeeId
            JOIN security.UserAccount u ON u.PersonId=e.PersonId AND u.Status='active'
            WHERE ca.SchoolId=@s AND ca.CoverAssignmentId=@id
              AND EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.SchoolId=ca.SchoolId AND m.UserId=u.UserId
                AND m.MemberType='teacher' AND m.Status='active' AND @today BETWEEN m.ValidFrom AND COALESCE(m.ValidTo,'99991231'));
            """, ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue))))
            await notice.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, "cover.create", "attendance.CoverAssignment", id, new
        {
            x.LeaveId,
            x.LessonId,
            x.SubstituteId,
            x.Date,
            x.Note
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
    public async Task<object> CancelCoverAsync(AccountSession a, Guid? requested, Guid id, CoverDecisionInput x, CancellationToken ct)
    {
        Text(x.Note, 1000, "سبب إلغاء التكليف");
        var school = School(a, requested);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "cover.manage", ct);
        await using (var cmd = Command(c, t, "UPDATE attendance.CoverAssignment SET Status='cancelled',Reason=@note WHERE SchoolId=@s AND CoverAssignmentId=@id AND Status='active';", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@note", SqlDbType.NVarChar, x.Note.Trim())))
            if (await cmd.ExecuteNonQueryAsync(ct) != 1)
                throw new OperationProblem(409, "التكليف غير متاح أو سبق إلغاؤه.");
        await Audit(c, t, a, school, scope.Org, "cover.cancel", "attendance.CoverAssignment", id, new
        {
            x.Note
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
}
