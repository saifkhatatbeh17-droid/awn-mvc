using System.Data;
using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Timetables;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record WorkloadConfigurationInput(Guid TermId,Guid SubjectId,Guid? GradeId,Guid? EmployeeId,
 [Range(1,50)] int Periods,[Range(0,50)] int Reduction,string? ReductionReason,[Required,StringLength(500)] string Note,string? Revision);

public sealed partial class TimetableService
{
 public async Task<object> WorkloadAsync(AccountSession actor,Guid school,Guid termId,WorkloadConfigurationInput? input,CancellationToken ct)
 {
  await using var c=accounts.Connect();await c.OpenAsync(ct);
  await using var t=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable,ct);
  var scope=await Scope(c,t,actor,school,false,false,ct);
  if(actor.Role is not("principal" or "school_admin")||!await SqlPermissionGate.AllowsAsync(c,t,actor,"teaching.manage",ct))throw new TimetableProblem(403,"إعداد الأنصبة من صلاحية إدارة التعليم في المدرسة.");
  async Task<List<Dictionary<string,object?>>> Read(string sql,params(string,SqlDbType,object?)[] extra){await using var q=Cmd(c,t,sql,new(string,SqlDbType,object?)[]{("@s",SqlDbType.UniqueIdentifier,school),("@t",SqlDbType.UniqueIdentifier,termId)}.Concat(extra).ToArray());var result=new List<Dictionary<string,object?>>();await using var r=await q.ExecuteReaderAsync(ct);while(await r.ReadAsync(ct))result.Add(Row(r));return result;}
  var terms=await Read("SELECT TermId FROM core.AcademicTerm WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND TermId=@t AND Status IN('active','planned');");
  if(terms.Count!=1)throw new TimetableProblem(404,"الفصل الدراسي غير متاح.");
  if(input is not null)
  {
   if(input.TermId!=termId||input.SubjectId==Guid.Empty||input.Periods is <1 or >50||input.Reduction<0||input.Reduction>input.Periods||string.IsNullOrWhiteSpace(input.Note)||(input.GradeId is null)==(input.EmployeeId is null)||input.Reduction>0&&string.IsNullOrWhiteSpace(input.ReductionReason)||input.ReductionReason?.Length>500)throw new TimetableProblem(400,"أكمل بيانات التهيئة وسبب التعديل والتخفيض إن وجد.");
   var teacher=input.EmployeeId is not null;
   var reference=teacher?"SELECT e.EmployeeId FROM people.EmployeeProfile e WHERE e.SchoolId=@s AND e.EmployeeId=@ref AND e.EmploymentStatus='active' AND EXISTS(SELECT 1 FROM security.UserAccount u JOIN security.UserRole ur ON ur.UserId=u.UserId JOIN security.Role r ON r.RoleId=ur.RoleId WHERE u.PersonId=e.PersonId AND u.Status='active' AND ur.SchoolId=@s AND r.Code='teacher' AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME()));":"SELECT g.GradeLevelId FROM academic.GradeLevel g JOIN academic.Subject su ON su.SchoolId=g.SchoolId AND(su.StageId IS NULL OR su.StageId=g.StageId) WHERE g.SchoolId=@s AND g.GradeLevelId=@ref AND su.SubjectId=@su AND su.Status='active' AND g.Status='active';";
   var ps=new(string,SqlDbType,object?)[]{("@ref",SqlDbType.UniqueIdentifier,teacher?input.EmployeeId:input.GradeId),("@su",SqlDbType.UniqueIdentifier,input.SubjectId)};
   if((await Read(reference,ps)).Count!=1||(await Read("SELECT SubjectId FROM academic.Subject WHERE SchoolId=@s AND SubjectId=@su AND Status='active';",ps)).Count!=1)throw new TimetableProblem(400,"تحقق من المادة والصف أو المعلم ضمن المدرسة.");
   var table=teacher?"academic.TeacherWeeklyCapacity":"academic.SubjectWeeklyRequirement";
   var key=teacher?"EmployeeId=@ref":"GradeLevelId=@ref AND SubjectId=@su";
   var old=await Read($"SELECT RowVersion AS revision FROM {table} WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND TermId=@t AND {key};",ps);
   var expected=old.Count==0?null:Convert.ToBase64String((byte[])old[0]["revision"]!);
   if(!string.Equals(input.Revision,expected,StringComparison.Ordinal))throw new TimetableProblem(409,"تغيرت التهيئة؛ حدّث البيانات قبل الحفظ.");
   string conflictSql=teacher?"SELECT SUM(WeeklyPeriods) total FROM academic.TeachingAssignment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND TermId=@t AND EmployeeId=@ref AND Status='active' HAVING SUM(WeeklyPeriods)>@limit OR MAX(CASE WHEN SubjectId<>@su THEN 1 ELSE 0 END)=1;":"SELECT SUM(a.WeeklyPeriods) total FROM academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) JOIN academic.ClassSection cl ON cl.ClassSectionId=a.ClassSectionId WHERE a.SchoolId=@s AND a.TermId=@t AND cl.GradeLevelId=@ref AND a.SubjectId=@su AND a.Status='active' GROUP BY a.ClassSectionId HAVING SUM(a.WeeklyPeriods)>@limit;";
   if((await Read(conflictSql,ps.Concat(new[]{("@limit",SqlDbType.Int,(object?)(teacher?input.Periods-input.Reduction:input.Periods))}).ToArray())).Count>0)throw new TimetableProblem(409,"تتعارض التهيئة مع إسنادات قائمة. راجع الأنصبة المسندة قبل تخفيض الطاقة أو تغيير المادة.");
   var sql=teacher?(old.Count==0?"INSERT academic.TeacherWeeklyCapacity(SchoolId,TermId,EmployeeId,SubjectId,BasePeriods,ReductionPeriods,ReductionReason) VALUES(@s,@t,@ref,@su,@n,@reduction,@reason);":"UPDATE academic.TeacherWeeklyCapacity SET SubjectId=@su,BasePeriods=@n,ReductionPeriods=@reduction,ReductionReason=@reason WHERE SchoolId=@s AND TermId=@t AND EmployeeId=@ref;"):(old.Count==0?"INSERT academic.SubjectWeeklyRequirement(SchoolId,TermId,GradeLevelId,SubjectId,WeeklyPeriods) VALUES(@s,@t,@ref,@su,@n);":"UPDATE academic.SubjectWeeklyRequirement SET WeeklyPeriods=@n WHERE SchoolId=@s AND TermId=@t AND GradeLevelId=@ref AND SubjectId=@su;");
   await using var save=Cmd(c,t,sql,new(string,SqlDbType,object?)[]{("@s",SqlDbType.UniqueIdentifier,school),("@t",SqlDbType.UniqueIdentifier,termId),("@ref",SqlDbType.UniqueIdentifier,teacher?input.EmployeeId:input.GradeId),("@su",SqlDbType.UniqueIdentifier,input.SubjectId),("@n",SqlDbType.Int,input.Periods),("@reduction",SqlDbType.Int,input.Reduction),("@reason",SqlDbType.NVarChar,input.ReductionReason)});await save.ExecuteNonQueryAsync(ct);
   await using var audit=Cmd(c,t,"INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES(@org,@s,@u,'workload.configuration.save',@entity,@id,'success',@meta);",("@org",SqlDbType.UniqueIdentifier,scope.Org),("@s",SqlDbType.UniqueIdentifier,school),("@u",SqlDbType.UniqueIdentifier,actor.Id),("@entity",SqlDbType.VarChar,table),("@id",SqlDbType.NVarChar,(teacher?input.EmployeeId:input.GradeId).ToString()),("@meta",SqlDbType.NVarChar,JsonSerializer.Serialize(input)));await audit.ExecuteNonQueryAsync(ct);
  }
  var requirements=await Read("SELECT r.GradeLevelId AS gradeId,r.SubjectId AS subjectId,r.WeeklyPeriods AS periods,r.RowVersion AS revision,g.Name AS gradeName,su.Name AS subjectName,(SELECT COUNT(*) FROM academic.ClassSection cl JOIN core.AcademicTerm term ON term.SchoolId=cl.SchoolId AND term.SchoolYearId=cl.SchoolYearId WHERE cl.SchoolId=r.SchoolId AND term.TermId=r.TermId AND cl.GradeLevelId=r.GradeLevelId AND cl.Status='active') AS sections FROM academic.SubjectWeeklyRequirement r JOIN academic.GradeLevel g ON g.GradeLevelId=r.GradeLevelId JOIN academic.Subject su ON su.SubjectId=r.SubjectId WHERE r.SchoolId=@s AND r.TermId=@t AND g.Status='active' AND su.Status='active' ORDER BY g.Name,su.Name;");
  var capacities=await Read("SELECT x.EmployeeId AS employeeId,x.SubjectId AS subjectId,x.BasePeriods AS periods,x.ReductionPeriods AS reduction,x.ReductionReason AS reductionReason,x.RowVersion AS revision,su.Name AS subjectName,CONCAT(p.GivenName,N' ',p.FamilyName) AS employeeName,CASE WHEN e.EmploymentStatus='active' AND EXISTS(SELECT 1 FROM security.UserAccount u JOIN security.UserRole ur ON ur.UserId=u.UserId JOIN security.Role rr ON rr.RoleId=ur.RoleId JOIN security.SchoolMembership m ON m.UserId=u.UserId AND m.SchoolId=ur.SchoolId AND m.MemberType='teacher' WHERE u.PersonId=e.PersonId AND u.Status='active' AND ur.SchoolId=x.SchoolId AND rr.Code='teacher' AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME()) AND m.Status='active' AND m.ValidFrom<=CONVERT(date,SYSUTCDATETIME()) AND(m.ValidTo IS NULL OR m.ValidTo>=CONVERT(date,SYSUTCDATETIME()))) THEN 'active' ELSE 'unavailable' END AS employmentStatus,(SELECT COALESCE(SUM(a.WeeklyPeriods),0) FROM academic.TeachingAssignment a WHERE a.SchoolId=x.SchoolId AND a.TermId=x.TermId AND a.EmployeeId=x.EmployeeId AND a.Status='active') AS assigned FROM academic.TeacherWeeklyCapacity x JOIN people.EmployeeProfile e ON e.EmployeeId=x.EmployeeId JOIN people.Person p ON p.PersonId=e.PersonId JOIN academic.Subject su ON su.SubjectId=x.SubjectId WHERE x.SchoolId=@s AND x.TermId=@t ORDER BY p.GivenName,p.FamilyName;");
  foreach(var row in requirements.Concat(capacities))row["revision"]=Convert.ToBase64String((byte[])row["revision"]!);
  var subjects=requirements.Concat(capacities).Select(r=>(Guid)r["subjectId"]!).Distinct();
  var balance=subjects.Select(id=>{
   var demand=requirements.Where(r=>(Guid)r["subjectId"]! ==id).Sum(r=>Convert.ToInt32(r["periods"])*Convert.ToInt32(r["sections"]));
   var teachers=capacities.Where(r=>(Guid)r["subjectId"]! ==id&&(string)r["employmentStatus"]! =="active").ToList();
   var supply=teachers.Sum(r=>Convert.ToInt32(r["periods"])-Convert.ToInt32(r["reduction"]));
   var recommended=WorkloadBalance.Recommend(demand,teachers.Select(r=>Convert.ToInt32(r["periods"])-Convert.ToInt32(r["reduction"])).ToArray(),teachers.Select(r=>Convert.ToInt32(r["assigned"])).ToArray());
   for(var i=0;i<teachers.Count;i++)teachers[i]["recommended"]=recommended[i];
   return new{subjectId=id,subjectName=requirements.Concat(capacities).First(r=>(Guid)r["subjectId"]! ==id)["subjectName"],demand,supply,gap=demand-supply,teachers=teachers.Count,assigned=teachers.Sum(r=>Convert.ToInt32(r["assigned"]))};
  }).ToArray();
  await t.CommitAsync(ct);return new{requirements,capacities,balance};
 }
}
