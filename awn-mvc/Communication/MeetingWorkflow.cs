using System.Data;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Communication;
public sealed partial class CommunicationService
{
 private static async Task<string> SchoolZone(SqlConnection c,SqlTransaction? t,Guid school,CancellationToken ct){await using var cmd=Command(c,t,"SELECT TimeZoneId FROM core.School WHERE SchoolId=@s;",("@s",SqlDbType.UniqueIdentifier,school));var zone=(string)(await cmd.ExecuteScalarAsync(ct))!;return TimeZoneInfo.TryConvertWindowsIdToIanaId(zone,out var iana)?iana:zone;}
 private static async Task MeetingAvailable(SqlConnection c,SqlTransaction t,Guid school,Guid employee,DateTime start,DateTime end,CancellationToken ct)
 {
  var zone=TimeZoneInfo.FindSystemTimeZoneById(await SchoolZone(c,t,school,ct));var local=TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(start,DateTimeKind.Utc),zone);var localEnd=TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(end,DateTimeKind.Utc),zone);
  if(start<=DateTime.UtcNow||end<=start||local.Date!=localEnd.Date||(end-start).TotalHours>8)throw new OperationProblem(400,"اختر فترة مستقبلية في يوم واحد، بمدة لا تتجاوز 8 ساعات.");
  await using var cmd=Command(c,t,"""
  SELECT (SELECT COUNT(*) FROM academic.TimetableLesson l JOIN academic.TeachingAssignment ta ON ta.SchoolId=l.SchoolId AND ta.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.PeriodDefinition p ON p.PeriodId=l.PeriodId JOIN core.AcademicTerm term ON term.TermId=l.TermId WHERE l.SchoolId=@s AND ta.EmployeeId=@e AND ta.Status='active' AND l.Status='active' AND l.DayOfWeek=@day AND @date BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,term.EndDate) AND @date BETWEEN term.StartDate AND term.EndDate AND p.StartTime<@end AND @start<p.EndTime)
  +(SELECT COUNT(*) FROM attendance.LeaveRequest r WHERE r.SchoolId=@s AND r.EmployeeId=@e AND r.Status='approved' AND @date BETWEEN r.StartDate AND r.EndDate AND(r.StartTimeLocal IS NULL OR(r.StartTimeLocal<@end AND @start<r.EndTimeLocal)))
  +(SELECT COUNT(*) FROM attendance.CoverAssignment ca JOIN academic.TimetableLesson l ON l.TimetableLessonId=ca.TimetableLessonId JOIN academic.PeriodDefinition p ON p.PeriodId=l.PeriodId WHERE ca.SchoolId=@s AND ca.SubstituteEmployeeId=@e AND ca.Status='active' AND ca.CoverDate=@date AND p.StartTime<@end AND @start<p.EndTime);
  """,("@s",SqlDbType.UniqueIdentifier,school),("@e",SqlDbType.UniqueIdentifier,employee),("@date",SqlDbType.Date,local.Date),("@day",SqlDbType.TinyInt,((int)local.DayOfWeek+6)%7+1),("@start",SqlDbType.Time,local.TimeOfDay),("@end",SqlDbType.Time,localEnd.TimeOfDay));
  if(Convert.ToInt32(await cmd.ExecuteScalarAsync(ct))>0)throw new OperationProblem(409,"الفترة تتعارض مع حصة أو إشغال أو إجازة معتمدة للمعلم.");
 }
 private static async Task FamilyAvailable(SqlConnection c,SqlTransaction t,Guid school,Guid guardian,Guid student,DateTime start,DateTime end,Guid? exclude,CancellationToken ct)
 {
  var rows=await QueryRows(c,t,"SELECT a.AppointmentId FROM operations.Appointment a JOIN operations.OfficeHourSlot s ON s.SchoolId=a.SchoolId AND s.OfficeHourSlotId=a.OfficeHourSlotId WHERE a.SchoolId=@s AND(a.GuardianId=@g OR a.StudentId=@st) AND a.Status IN('requested','proposed','booked') AND(@id IS NULL OR a.AppointmentId<>@id) AND s.StartsAtUtc<@end AND @start<s.EndsAtUtc;",ct,("@s",SqlDbType.UniqueIdentifier,school),("@g",SqlDbType.UniqueIdentifier,guardian),("@st",SqlDbType.UniqueIdentifier,student),("@start",SqlDbType.DateTime2,start),("@end",SqlDbType.DateTime2,end),("@id",SqlDbType.UniqueIdentifier,exclude));
  if(rows.Count>0)throw new OperationProblem(409,"لولي الأمر أو الطالب لقاء آخر في هذه الفترة.");
 }
 private static async Task NotifyAppointment(SqlConnection c,SqlTransaction t,Guid school,Guid appointment,bool toTeacher,DateOnly today,CancellationToken ct)
 {
  await ExecCommand(c,t,"INSERT learning.Notification(SchoolId,RecipientUserId,Title,Body) SELECT DISTINCT @s,u.UserId,N'تحديث لقاء ولي أمر',CONCAT(CASE a.Status WHEN 'requested' THEN N'طلب لقاء جديد بانتظار تأكيد المعلم' WHEN 'proposed' THEN N'اقترح المعلم موعدًا بديلًا بانتظار موافقة ولي الأمر' WHEN 'booked' THEN N'تم تأكيد اللقاء' WHEN 'cancelled' THEN N'تم إلغاء اللقاء' WHEN 'completed' THEN N'تم تسجيل إتمام اللقاء' ELSE N'تم تحديث حالة اللقاء' END,N'. تفاصيل الموعد وملاحظة القرار في قسم لقاءات أولياء الأمور.') FROM operations.Appointment a JOIN operations.OfficeHourSlot s ON s.SchoolId=a.SchoolId AND s.OfficeHourSlotId=a.OfficeHourSlotId JOIN people.EmployeeProfile e ON e.SchoolId=s.SchoolId AND e.EmployeeId=s.EmployeeId JOIN people.GuardianProfile g ON g.GuardianId=a.GuardianId JOIN security.UserAccount u ON u.PersonId=CASE WHEN @teacher=1 THEN e.PersonId ELSE g.PersonId END WHERE a.SchoolId=@s AND a.AppointmentId=@id AND u.Status='active' AND EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=u.UserId AND m.SchoolId=@s AND m.Status='active' AND @today BETWEEN m.ValidFrom AND COALESCE(m.ValidTo,'99991231')) AND security.HasSchoolPermission(u.UserId,@s,CASE WHEN @teacher=1 THEN 'appointments.manage' ELSE 'appointments.request' END)=1;",ct,("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,appointment),("@teacher",SqlDbType.Bit,toTeacher),("@today",SqlDbType.Date,today.ToDateTime(TimeOnly.MinValue)));
 }
 public async Task<object> MeetingHistory(AccountSession a,Guid school,CancellationToken ct){
  var schoolId=School(a,school);await using var c=accounts.Connect();await c.OpenAsync(ct);await Scope(c,null,a,schoolId,a.Role=="parent"?"appointments.request":"appointments.manage",ct);
  var rows=await QueryRows(c,null,"SELECT ap.AppointmentId AS appointmentId,ap.OfficeHourSlotId AS id,ap.Status AS appointmentStatus,ap.Revision AS appointmentRevision,ap.Reason AS appointmentReason,ap.DecisionNote AS decisionNote,s.EmployeeId AS employeeId,s.StartsAtUtc AS startsAt,s.EndsAtUtc AS endsAt,CONCAT(p.GivenName,N' ',p.FamilyName) AS employeeName,CONCAT(gp.GivenName,N' ',gp.FamilyName) AS guardianName,CONCAT(sp.GivenName,N' ',sp.FamilyName) AS studentName FROM operations.Appointment ap JOIN operations.OfficeHourSlot s ON s.SchoolId=ap.SchoolId AND s.OfficeHourSlotId=ap.OfficeHourSlotId JOIN people.EmployeeProfile e ON e.SchoolId=s.SchoolId AND e.EmployeeId=s.EmployeeId JOIN people.Person p ON p.PersonId=e.PersonId JOIN people.GuardianProfile g ON g.GuardianId=ap.GuardianId JOIN people.Person gp ON gp.PersonId=g.PersonId JOIN people.StudentProfile st ON st.SchoolId=ap.SchoolId AND st.StudentId=ap.StudentId JOIN people.Person sp ON sp.PersonId=st.PersonId WHERE ap.SchoolId=@s AND((@role='teacher' AND EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@u AND u.PersonId=e.PersonId)) OR(@role='parent' AND EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@u AND u.PersonId=g.PersonId)) OR @role IN('principal','admin','school_admin')) ORDER BY s.StartsAtUtc DESC,ap.AppointmentId;",ct,("@s",SqlDbType.UniqueIdentifier,schoolId),("@u",SqlDbType.UniqueIdentifier,a.Id),("@role",SqlDbType.VarChar,a.Role));return new{records=rows,timeZone=await SchoolZone(c,null,schoolId,ct)};
 }
 public async Task<object> DecideAppointment(AccountSession a,Guid school,Guid id,AppointmentDecisionInput x,CancellationToken ct)
 {
  var schoolId=School(a,school);if(x.Note?.Length>1000)throw new OperationProblem(400,"ملاحظة القرار طويلة.");
  await using var c=accounts.Connect();await c.OpenAsync(ct);await using var t=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable,ct);
  var scope=await Scope(c,t,a,schoolId,a.Role=="parent"?"appointments.request":"appointments.manage",ct);
  var rows=await QueryRows(c,t,"SELECT ap.AppointmentId AS id,ap.Status AS status,ap.Revision AS revision,ap.OfficeHourSlotId AS slotId,s.EmployeeId AS employeeId,s.StartsAtUtc AS start,s.EndsAtUtc AS [end],ap.GuardianId AS guardianId,ap.StudentId AS studentId FROM operations.Appointment ap WITH(UPDLOCK,HOLDLOCK) JOIN operations.OfficeHourSlot s ON s.SchoolId=ap.SchoolId AND s.OfficeHourSlotId=ap.OfficeHourSlotId WHERE ap.SchoolId=@s AND ap.AppointmentId=@id AND ((@role='parent' AND EXISTS(SELECT 1 FROM people.GuardianProfile g JOIN security.UserAccount u ON u.PersonId=g.PersonId WHERE g.GuardianId=ap.GuardianId AND u.UserId=@u)) OR(@role='teacher' AND EXISTS(SELECT 1 FROM people.EmployeeProfile e JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE e.SchoolId=s.SchoolId AND e.EmployeeId=s.EmployeeId AND u.UserId=@u)) OR @role IN('admin','principal','school_admin'));",ct,("@s",SqlDbType.UniqueIdentifier,schoolId),("@id",SqlDbType.UniqueIdentifier,id),("@u",SqlDbType.UniqueIdentifier,a.Id),("@role",SqlDbType.VarChar,a.Role));
  if(rows.Count!=1)throw new OperationProblem(404,"اللقاء غير متاح لحسابك.");var row=rows[0];Revision((string)row["revision"]!,x.Revision);var state=(string)row["status"]!;bool parent=a.Role=="parent";string next;
  if(x.Action=="cancelled"&&state is "requested" or "proposed" or "booked")next="cancelled";
  else if(!parent&&x.Action=="booked"&&state=="requested" ||parent&&x.Action=="booked"&&state=="proposed")next="booked";
  else if(!parent&&x.Action=="propose"&&state is "requested" or "booked")next="proposed";
  else if(!parent&&x.Action is "completed" or "no_show"&&state=="booked"&&(DateTime)row["start"]!<=DateTime.UtcNow)next=x.Action;
  else throw new OperationProblem(409,"الإجراء لا يناسب حالة اللقاء أو دورك.");
  var slot=(Guid)row["slotId"]!;
  if(next=="proposed"){
   if(x.ProposedSlotId is not Guid proposed ||proposed==slot)throw new OperationProblem(400,"اختر فترة بديلة مختلفة.");
   var target=await QueryRows(c,t,"SELECT StartsAtUtc AS start,EndsAtUtc AS [end] FROM operations.OfficeHourSlot WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND OfficeHourSlotId=@id AND EmployeeId=@e AND Status='open';",ct,("@s",SqlDbType.UniqueIdentifier,schoolId),("@id",SqlDbType.UniqueIdentifier,proposed),("@e",SqlDbType.UniqueIdentifier,row["employeeId"]));
   if(target.Count!=1)throw new OperationProblem(409,"الموعد البديل غير متاح لنفس المعلم.");
   await MeetingAvailable(c,t,schoolId,(Guid)row["employeeId"]!,(DateTime)target[0]["start"]!,(DateTime)target[0]["end"]!,ct);
   await FamilyAvailable(c,t,schoolId,(Guid)row["guardianId"]!,(Guid)row["studentId"]!,(DateTime)target[0]["start"]!,(DateTime)target[0]["end"]!,id,ct);
   await ExecCommand(c,t,"UPDATE operations.OfficeHourSlot SET Status='open' WHERE SchoolId=@s AND OfficeHourSlotId=@old;UPDATE operations.OfficeHourSlot SET Status='closed' WHERE SchoolId=@s AND OfficeHourSlotId=@new;",ct,("@s",SqlDbType.UniqueIdentifier,schoolId),("@old",SqlDbType.UniqueIdentifier,slot),("@new",SqlDbType.UniqueIdentifier,proposed));slot=proposed;
  }else if(next=="booked") await MeetingAvailable(c,t,schoolId,(Guid)row["employeeId"]!,(DateTime)row["start"]!,(DateTime)row["end"]!,ct);
  await ExecCommand(c,t,"UPDATE operations.Appointment SET Status=@status,OfficeHourSlotId=@slot,DecisionNote=@note WHERE SchoolId=@s AND AppointmentId=@id;",ct,("@s",SqlDbType.UniqueIdentifier,schoolId),("@id",SqlDbType.UniqueIdentifier,id),("@status",SqlDbType.VarChar,next),("@slot",SqlDbType.UniqueIdentifier,slot),("@note",SqlDbType.NVarChar,x.Note?.Trim()));
  if(next=="cancelled"&&(DateTime)row["start"]!>DateTime.UtcNow)await ExecCommand(c,t,"UPDATE operations.OfficeHourSlot SET Status='open' WHERE SchoolId=@s AND OfficeHourSlotId=@id;",ct,("@s",SqlDbType.UniqueIdentifier,schoolId),("@id",SqlDbType.UniqueIdentifier,slot));
  await NotifyAppointment(c,t,schoolId,id,parent,scope.Today,ct);await Audit(c,t,a,schoolId,scope.Org,"appointment."+next,"operations.Appointment",id,new{x.Note,previous=state,slot},ct);await t.CommitAsync(ct);return new{id,status=next};
 }
}
