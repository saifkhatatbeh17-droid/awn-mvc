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
public sealed record AutoDistributionInput(Guid EmployeeId, Guid TermId, bool Apply = false, string? Token = null);

internal sealed record AutoWindowSlot(AutoSlot Slot, DateOnly From, DateOnly To);

public sealed partial class TimetableService
{
    public async Task<object> DistributeAsync(AccountSession actor, Guid school, AutoDistributionInput input, CancellationToken ct)
    {
        if (input.EmployeeId == Guid.Empty || input.TermId == Guid.Empty) throw new TimetableProblem(400, "اختر المعلم والفصل الدراسي.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, actor, school, false, false, ct);
        if (actor.Role is not ("principal" or "school_admin") || !await SqlPermissionGate.AllowsAsync(c,t,actor,"teaching.manage",ct))
            throw new TimetableProblem(403, "لا تملك صلاحية توزيع إسنادات المعلمين.");
        await using (var gate = Cmd(c,t,"DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000;IF @r<0 THROW 52562,'Coverage busy',1;",("@resource",SqlDbType.NVarChar,"Awn.Cover."+school)))
            await gate.ExecuteNonQueryAsync(ct);
        async Task<List<Dictionary<string,object?>>> Read(string sql, params (string,SqlDbType,object?)[] extra)
        {
            await using var cmd = Cmd(c,t,sql,new (string,SqlDbType,object?)[]{("@s",SqlDbType.UniqueIdentifier,school),("@term",SqlDbType.UniqueIdentifier,input.TermId),("@employee",SqlDbType.UniqueIdentifier,input.EmployeeId)}.Concat(extra).ToArray());
            var list = new List<Dictionary<string,object?>>();
            await using var r = await cmd.ExecuteReaderAsync(ct);
            while(await r.ReadAsync(ct)) list.Add(Row(r));
            return list;
        }
        var termRows=await Read("SELECT TermId AS id,SchoolYearId AS yearId,StartDate AS startDate,EndDate AS endDate FROM core.AcademicTerm WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND TermId=@term AND Status IN('active','planned');");
        if(termRows.Count!=1)throw new TimetableProblem(404,"الفصل الدراسي غير متاح.");
        var term=termRows[0];
        var from=(DateOnly)term["startDate"]!;
        if(scope.Today>from)from=scope.Today;
        var to=(DateOnly)term["endDate"]!;
        if(from>to)throw new TimetableProblem(409,"انتهى الفصل الدراسي؛ لا يمكن إنشاء جدول جديد له.");
        var rows=await Read("SELECT a.TeachingAssignmentId AS id,a.WeeklyPeriods AS weekly,CONCAT(su.Name,N' · ',cl.Name) AS label FROM academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) JOIN academic.Subject su ON su.SubjectId=a.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=a.ClassSectionId WHERE a.SchoolId=@s AND a.EmployeeId=@employee AND a.TermId=@term AND a.Status='active' ORDER BY a.TeachingAssignmentId;");
        if(rows.Count==0)throw new TimetableProblem(400,"أسند شعبة للمعلم أولًا.");
        if(rows.Any(r=>r["weekly"] is null))throw new TimetableProblem(409,"حدد عدد الحصص الأسبوعية لكل شعب المعلم قبل التوزيع.");
        var assignments=new List<AutoAssignment>();
        foreach(var row in rows)
        {
            var a=await Assignment(c,t,school,(Guid)row["id"]!,true,ct);
            var subjectRows=await Read("SELECT SubjectId AS id FROM academic.TeachingAssignment WHERE TeachingAssignmentId=@id AND SchoolId=@s;",("@id",SqlDbType.UniqueIdentifier,row["id"]));
            var workloadError=await WorkloadRules.Check(c,t,school,a.Employee,input.TermId,(Guid)subjectRows[0]["id"]!,a.Class,(Guid)row["id"]!,Convert.ToInt32(row["weekly"]),ct);
            if(workloadError is not null)throw new TimetableProblem(409,workloadError);
            assignments.Add(new AutoAssignment((Guid)row["id"]!,a.Employee,a.Class,(string)row["label"]!,Convert.ToInt32(row["weekly"]),a.RequiredCapacity));
        }
        var pRows=await Read("SELECT PeriodId AS id,Name AS name,StartTime AS startTime,EndTime AS endTime FROM academic.PeriodDefinition WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND Status='active' ORDER BY SequenceNo,PeriodId;");
        int Minutes(object? value)=>(int)TimeOnly.Parse((string)value!).ToTimeSpan().TotalSeconds;
        var periods=pRows.Select(r=>new AutoPeriod((Guid)r["id"]!,(string)r["name"]!,Minutes(r["startTime"]),Minutes(r["endTime"]))).ToList();
        var rRows=await Read("SELECT RoomId AS id,Name AS name,Capacity AS capacity FROM academic.Room WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND Status='active' ORDER BY RoomId;");
        var rooms=rRows.Select(r=>new AutoRoom((Guid)r["id"]!,(string)r["name"]!,r["capacity"] is null?int.MaxValue:Convert.ToInt32(r["capacity"]))).ToList();
        if(periods.Count==0||rooms.Count==0)throw new TimetableProblem(409,"يحتاج التوزيع إلى أوقات حصص وقاعات فعالة مسجلة للمدرسة.");
        var fixedRows=await Read("SELECT l.TimetableLessonId AS id,l.TeachingAssignmentId AS assignmentId,a.EmployeeId AS employeeId,a.ClassSectionId AS classId,l.DayOfWeek AS day,l.PeriodId AS periodId,l.RoomId AS roomId,p.StartTime AS startTime,p.EndTime AS endTime,l.EffectiveFrom AS starts,l.EffectiveTo AS ends FROM academic.TimetableLesson l WITH(UPDLOCK,HOLDLOCK) JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.PeriodDefinition p WITH(UPDLOCK,HOLDLOCK) ON p.PeriodId=l.PeriodId WHERE l.SchoolId=@s AND l.Status='active' AND l.EffectiveFrom<=@to AND COALESCE(l.EffectiveTo,'99991231')>=@from ORDER BY l.TimetableLessonId;",("@from",SqlDbType.Date,from.ToDateTime(TimeOnly.MinValue)),("@to",SqlDbType.Date,to.ToDateTime(TimeOnly.MinValue)));
        var ids=assignments.Select(a=>a.Id).ToHashSet();
        var coverRows=await Read("SELECT ca.CoverAssignmentId AS id,ca.CoverDate AS coverDate,ca.SubstituteEmployeeId AS employeeId,a.ClassSectionId AS classId,l.DayOfWeek AS day,l.PeriodId AS periodId,l.RoomId AS roomId,p.StartTime AS startTime,p.EndTime AS endTime FROM attendance.CoverAssignment ca WITH(UPDLOCK,HOLDLOCK) JOIN academic.TimetableLesson l ON l.TimetableLessonId=ca.TimetableLessonId JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.PeriodDefinition p ON p.PeriodId=l.PeriodId WHERE ca.SchoolId=@s AND ca.Status='active' AND ca.CoverDate BETWEEN @from AND @to ORDER BY ca.CoverAssignmentId;",("@from",SqlDbType.Date,from.ToDateTime(TimeOnly.MinValue)),("@to",SqlDbType.Date,to.ToDateTime(TimeOnly.MinValue)));
        AutoSlot FixedSlot(Dictionary<string,object?> r, bool cover=false)=>new(cover?Guid.Empty:(Guid)r["assignmentId"]!,(Guid)r["employeeId"]!,(Guid)r["classId"]!,Convert.ToInt32(r["day"]),(Guid)r["periodId"]!,(Guid?)r["roomId"],Minutes(r["startTime"]),Minutes(r["endTime"]));
        // Split at the teacher's existing effective-date boundaries. Each interval must
        // independently fulfill the weekly quota without rewriting established lessons.
        var boundaries=new SortedSet<DateOnly>{from,to.AddDays(1)};
        foreach(var r in fixedRows.Where(r=>ids.Contains((Guid)r["assignmentId"]!)))
        {
            var starts=(DateOnly)r["starts"]!;
            if(starts>from&&starts<=to)boundaries.Add(starts);
            if(r["ends"] is DateOnly ends&&ends>=from&&ends<to)boundaries.Add(ends.AddDays(1));
        }
        if(boundaries.Count>65)throw new TimetableProblem(409,"فترات الجدول كثيرة؛ راجع فترات سريان الحصص قبل إعادة التوزيع.");
        var points=boundaries.ToArray();var planned=new List<AutoWindowSlot>();
        var planningTimer=System.Diagnostics.Stopwatch.StartNew();
        for(var i=0;i<points.Length-1;i++)
        {
            if(planningTimer.Elapsed>TimeSpan.FromSeconds(12))throw new TimetableProblem(409,"تعذر إكمال توزيع فترات الفصل ضمن الوقت المتاح؛ راجع كثافة النصاب وفترات الحصص المثبتة.");
            var begins=points[i];var ends=points[i+1].AddDays(-1);
            var fixedSlots=fixedRows.Where(r=>(DateOnly)r["starts"]!<=ends&&(r["ends"] is not DateOnly last||last>=begins)).Select(r=>FixedSlot(r)).ToList();
            if(fixedSlots.Any(slot=>ids.Contains(slot.Assignment)&&slot.Day is 5 or 6))throw new TimetableProblem(409,"توجد للمعلم حصص مثبتة يوم الجمعة أو السبت. راجعها قبل توزيع نصاب الأحد إلى الخميس.");
            fixedSlots.AddRange(coverRows.Where(r=>(DateOnly)r["coverDate"]!>=begins&&(DateOnly)r["coverDate"]!<=ends).Select(r=>FixedSlot(r,true)));
            var days=new[]{7,1,2,3,4}.Where(day=>Enumerable.Range(0,Math.Min(7,ends.DayNumber-begins.DayNumber+1)).Any(j=>Day(begins.AddDays(j))==day)).ToArray();
            if(days.Length==0)continue;
            planned.AddRange(AutoTimetablePlanner.Plan(assignments,periods,rooms,fixedSlots,days,ct).Select(slot=>new AutoWindowSlot(slot,begins,ends)));
            if(planned.Count>500)throw new TimetableProblem(409,"تعدد فترات السريان ينتج عددًا كبيرًا من الحصص. راجع فترات الجدول أولًا.");
        }
        var token=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new{school,input.EmployeeId,input.TermId,from,to,assignments,periods,rooms,fixedRows,coverRows,planned}))));
        if(input.Apply)
        {
            if(!string.Equals(input.Token,token,StringComparison.Ordinal))throw new TimetableProblem(409,"تغير النصاب أو الجدول منذ المعاينة. أنشئ معاينة جديدة قبل الحفظ.");
            foreach(var window in planned)
            {
                var slot=window.Slot;
                var period=periods.Single(p=>p.Id==slot.Period);
                var x=new ScheduleInput(null,null,null,null,null,null,null,slot.Assignment,slot.Day,slot.Period,slot.Room,window.From,window.To,"active",null,"توزيع تلقائي للنصاب الأسبوعي");
                await Conflicts(c,t,school,Guid.Empty,slot.Employee,slot.Class,x,TimeOnly.FromTimeSpan(TimeSpan.FromSeconds(period.Start)).ToString("HH:mm:ss"),TimeOnly.FromTimeSpan(TimeSpan.FromSeconds(period.End)).ToString("HH:mm:ss"),window.To,ct);
                await using var save=Cmd(c,t,"INSERT academic.TimetableLesson(SchoolId,SchoolYearId,TermId,TeachingAssignmentId,DayOfWeek,PeriodId,RoomId,EffectiveFrom,EffectiveTo,Status) VALUES(@s,@year,@term,@assignment,@day,@period,@room,@from,@to,'active');",("@s",SqlDbType.UniqueIdentifier,school),("@year",SqlDbType.UniqueIdentifier,term["yearId"]),("@term",SqlDbType.UniqueIdentifier,input.TermId),("@assignment",SqlDbType.UniqueIdentifier,slot.Assignment),("@day",SqlDbType.TinyInt,slot.Day),("@period",SqlDbType.UniqueIdentifier,slot.Period),("@room",SqlDbType.UniqueIdentifier,slot.Room),("@from",SqlDbType.Date,window.From.ToDateTime(TimeOnly.MinValue)),("@to",SqlDbType.Date,window.To.ToDateTime(TimeOnly.MinValue)));
                await save.ExecuteNonQueryAsync(ct);
            }
            await using var audit=Cmd(c,t,"INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@org,@s,@u,'timetable.auto.allocate','academic.TeachingAssignment',@employee,'success',@metadata);",("@org",SqlDbType.UniqueIdentifier,scope.Org),("@s",SqlDbType.UniqueIdentifier,school),("@u",SqlDbType.UniqueIdentifier,actor.Id),("@employee",SqlDbType.NVarChar,input.EmployeeId.ToString()),("@metadata",SqlDbType.NVarChar,JsonSerializer.Serialize(new{input.TermId,from,to,count=planned.Count,token})));
            await audit.ExecuteNonQueryAsync(ct);
            await t.CommitAsync(ct);
        }
        else await t.RollbackAsync(ct);
        return new{token,applied=input.Apply,from,to,total=assignments.Sum(a=>a.Weekly),existing=fixedRows.Count(r=>ids.Contains((Guid)r["assignmentId"]!)),records=planned.Select(w=>new{assignmentId=w.Slot.Assignment,label=assignments.Single(a=>a.Id==w.Slot.Assignment).Label,day=w.Slot.Day,periodName=periods.Single(p=>p.Id==w.Slot.Period).Name,startTime=TimeOnly.FromTimeSpan(TimeSpan.FromSeconds(w.Slot.Start)).ToString("HH:mm"),endTime=TimeOnly.FromTimeSpan(TimeSpan.FromSeconds(w.Slot.End)).ToString("HH:mm"),roomName=rooms.Single(r=>r.Id==w.Slot.Room).Name,effectiveFrom=w.From,effectiveTo=w.To}).ToArray()};
    }
}
