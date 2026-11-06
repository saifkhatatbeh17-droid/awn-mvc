using System.Data;
using System.Text.Json;
using awn_mvc.Authentication;
using awn_mvc.Timetables;
using awn_mvc.SchoolLinks;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;

var connection=Environment.GetEnvironmentVariable("AutoTimetableQA")??throw new Exception("Set AutoTimetableQA to an isolated clone.");
var builder=new SqlConnectionStringBuilder(connection);
if(!System.Text.RegularExpressions.Regex.IsMatch(builder.InitialCatalog,@"^Awn_AutoScheduleQA_\d{14}_[a-f0-9]{6}$"))throw new Exception("Only an isolated automatic schedule clone is allowed.");
await using var c=new SqlConnection(connection);await c.OpenAsync();
async Task<int> Count(){await using var cmd=new SqlCommand("SELECT COUNT(*) FROM academic.TimetableLesson",c);return Convert.ToInt32(await cmd.ExecuteScalarAsync());}
AccountSession Actor(SqlDataReader r)=>new(r.GetGuid(0),r.GetString(1),r.GetString(1),r.GetString(2),r.GetString(2),r.GetGuid(3),r.IsDBNull(4)?null:r.GetGuid(4),r.GetGuid(5),null,null,"");
AccountSession principal;
await using(var cmd=new SqlCommand("SELECT TOP(1) u.UserId,u.Username,r.Code,ur.UserRoleId,ur.OrganizationId,ur.SchoolId FROM security.UserAccount u JOIN security.UserRole ur ON ur.UserId=u.UserId JOIN security.Role r ON r.RoleId=ur.RoleId JOIN core.School s ON s.SchoolId=ur.SchoolId WHERE r.Code='principal' AND ur.Status='active' AND u.Status='active' AND EXISTS(SELECT 1 FROM academic.TeachingAssignment a JOIN core.AcademicTerm t ON t.TermId=a.TermId WHERE a.SchoolId=s.SchoolId AND a.Status='active' AND CONVERT(date,SYSUTCDATETIME()) BETWEEN t.StartDate AND t.EndDate) ORDER BY u.Username;",c))
await using(var r=await cmd.ExecuteReaderAsync()){if(!await r.ReadAsync())throw new Exception("No principal fixture");principal=Actor(r);}
Guid employee,term,assignment;
await using(var cmd=new SqlCommand("SELECT TOP(1) a.EmployeeId,a.TermId,a.TeachingAssignmentId FROM academic.TeachingAssignment a JOIN core.AcademicTerm t ON t.TermId=a.TermId JOIN people.EmployeeProfile e ON e.EmployeeId=a.EmployeeId WHERE a.SchoolId=@s AND a.Status='active' AND e.EmploymentStatus='active' AND t.Status='active' AND CONVERT(date,SYSUTCDATETIME()) BETWEEN t.StartDate AND t.EndDate ORDER BY (SELECT COUNT(*) FROM academic.TimetableLesson l WHERE l.TeachingAssignmentId=a.TeachingAssignmentId) DESC,a.TeachingAssignmentId;",c))
{cmd.Parameters.AddWithValue("@s",principal.SchoolId);await using var r=await cmd.ExecuteReaderAsync();if(!await r.ReadAsync())throw new Exception("No active teaching fixture");employee=r.GetGuid(0);term=r.GetGuid(1);assignment=r.GetGuid(2);}
await using(var cmd=new SqlCommand("UPDATE a SET WeeklyPeriods=CASE WHEN n.total=0 THEN 1 ELSE n.total END+CASE WHEN a.TeachingAssignmentId=@assignment THEN 2 ELSE 0 END FROM academic.TeachingAssignment a CROSS APPLY(SELECT COUNT(*) total FROM academic.TimetableLesson l WHERE l.TeachingAssignmentId=a.TeachingAssignmentId AND l.Status='active' AND CONVERT(date,SYSUTCDATETIME()) BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,'99991231')) n WHERE a.SchoolId=@s AND a.EmployeeId=@e AND a.TermId=@t AND a.Status='active';",c))
{cmd.Parameters.AddWithValue("@s",principal.SchoolId);cmd.Parameters.AddWithValue("@e",employee);cmd.Parameters.AddWithValue("@t",term);cmd.Parameters.AddWithValue("@assignment",assignment);await cmd.ExecuteNonQueryAsync();}
var config=new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{{"ConnectionStrings:Awn",connection}}).Build();
// Explicit test-only school settings; application migrations seed no quota values.
await using(var cmd=new SqlCommand("INSERT academic.SubjectWeeklyRequirement(SchoolId,TermId,GradeLevelId,SubjectId,WeeklyPeriods) SELECT DISTINCT a.SchoolId,a.TermId,cl.GradeLevelId,a.SubjectId,50 FROM academic.TeachingAssignment a JOIN academic.ClassSection cl ON cl.ClassSectionId=a.ClassSectionId WHERE a.EmployeeId=@e AND a.TermId=@t AND NOT EXISTS(SELECT 1 FROM academic.SubjectWeeklyRequirement r WHERE r.SchoolId=a.SchoolId AND r.TermId=a.TermId AND r.GradeLevelId=cl.GradeLevelId AND r.SubjectId=a.SubjectId); INSERT academic.TeacherWeeklyCapacity(SchoolId,TermId,EmployeeId,SubjectId,BasePeriods,ReductionPeriods) SELECT TOP(1) SchoolId,TermId,EmployeeId,SubjectId,50,0 FROM academic.TeachingAssignment a WHERE EmployeeId=@e AND TermId=@t AND NOT EXISTS(SELECT 1 FROM academic.TeacherWeeklyCapacity x WHERE x.SchoolId=a.SchoolId AND x.TermId=a.TermId AND x.EmployeeId=a.EmployeeId);",c)){cmd.Parameters.AddWithValue("@e",employee);cmd.Parameters.AddWithValue("@t",term);await cmd.ExecuteNonQueryAsync();}
var store=new SqlAccountStore(config,new PasswordHasher<Account>());
var service=new TimetableService(store);
Guid year,section,subject;string revision;int quota;
await using(var cmd=new SqlCommand("SELECT SchoolYearId,ClassSectionId,SubjectId,RowVersion,WeeklyPeriods FROM academic.TeachingAssignment WHERE TeachingAssignmentId=@id",c))
{cmd.Parameters.AddWithValue("@id",assignment);await using var r=await cmd.ExecuteReaderAsync();await r.ReadAsync();year=r.GetGuid(0);section=r.GetGuid(1);subject=r.GetGuid(2);revision=Convert.ToBase64String((byte[])r[3]);quota=r.GetInt32(4);}
var links=new SchoolLinksService(store);
if(quota>2){try{await links.SaveTeachingAsync(principal,principal.SchoolId!.Value,assignment,new(employee,year,term,section,subject,"active",revision,"QA invalid reduction",1),default);throw new Exception("Quota below fixed lessons accepted");}catch(LinkProblem e)when(e.Status==409){}}
await links.SaveTeachingAsync(principal,principal.SchoolId!.Value,assignment,new(employee,year,term,section,subject,"active",revision,"QA principal quota save",quota),default);
JsonElement Json(object value)=>JsonSerializer.SerializeToElement(value);
var configuration=Json(await service.WorkloadAsync(principal,principal.SchoolId!.Value,term,null,default));
var capacityRow=configuration.GetProperty("capacities").EnumerateArray().Single(r=>r.GetProperty("employeeId").GetGuid()==employee);
var capacityRevision=capacityRow.GetProperty("revision").GetString();
try{await service.WorkloadAsync(principal,principal.SchoolId.Value,term,new(term,subject,null,employee,50,1,null,"QA missing reduction reason",capacityRevision),default);throw new Exception("Reduction without reason accepted");}catch(TimetableProblem e)when(e.Status==400){}
try{await service.WorkloadAsync(principal,principal.SchoolId.Value,term,new(term,subject,null,employee,1,0,null,"QA unsafe capacity reduction",capacityRevision),default);throw new Exception("Capacity below assigned workload accepted");}catch(TimetableProblem e)when(e.Status==409){}
await service.WorkloadAsync(principal,principal.SchoolId.Value,term,new(term,subject,null,employee,50,0,null,"QA configuration save",capacityRevision),default);
var before=await Count();
var preview=Json(await service.DistributeAsync(principal,principal.SchoolId!.Value,new(employee,term),default));
var token=preview.GetProperty("token").GetString();var expected=preview.GetProperty("records").GetArrayLength();
if(expected<2||await Count()!=before)throw new Exception("Preview must not change persisted lessons and should propose multiple lessons");
try{await service.DistributeAsync(principal,principal.SchoolId.Value,new(employee,term,true,"stale"),default);throw new Exception("Stale preview accepted");}catch(TimetableProblem e) when(e.Status==409){}
if(await Count()!=before)throw new Exception("Stale preview changed data");
await using(var cmd=new SqlCommand("UPDATE academic.TeachingAssignment SET WeeklyPeriods=WeeklyPeriods+1 WHERE TeachingAssignmentId=@id;",c)){cmd.Parameters.AddWithValue("@id",assignment);await cmd.ExecuteNonQueryAsync();}
try{await service.DistributeAsync(principal,principal.SchoolId.Value,new(employee,term,true,token),default);throw new Exception("Changed quota accepted with old preview");}catch(TimetableProblem e)when(e.Status==409){}
await using(var cmd=new SqlCommand("UPDATE academic.TeachingAssignment SET WeeklyPeriods=WeeklyPeriods-1 WHERE TeachingAssignmentId=@id;",c)){cmd.Parameters.AddWithValue("@id",assignment);await cmd.ExecuteNonQueryAsync();}
if(await Count()!=before)throw new Exception("Changed quota preview saved lessons");
// Fail the second insertion to verify that the first insertion is rolled back too.
await using(var cmd=new SqlCommand($"CREATE OR ALTER TRIGGER academic.TR_AutoScheduleQA_Atomic ON academic.TimetableLesson AFTER INSERT AS BEGIN IF (SELECT COUNT(*) FROM academic.TimetableLesson)>{before+1} THROW 52999,'AutoSchedule QA injected failure',1; END;",c))await cmd.ExecuteNonQueryAsync();
try{await service.DistributeAsync(principal,principal.SchoolId.Value,new(employee,term,true,token),default);throw new Exception("Failure injection was ignored");}catch(SqlException e) when(e.Number==52999){}
if(await Count()!=before)throw new Exception("Partial timetable was saved after failure");
await using(var cmd=new SqlCommand("DROP TRIGGER academic.TR_AutoScheduleQA_Atomic;",c))await cmd.ExecuteNonQueryAsync();
var saved=Json(await service.DistributeAsync(principal,principal.SchoolId.Value,new(employee,term,true,token),default));
if(!saved.GetProperty("applied").GetBoolean()||await Count()!=before+expected)throw new Exception("Atomic apply did not persist exactly the preview");
try{await service.DistributeAsync(principal,principal.SchoolId.Value,new(employee,term,true,token),default);throw new Exception("Replayed preview accepted");}catch(TimetableProblem e) when(e.Status==409){}
if(await Count()!=before+expected)throw new Exception("Retry created duplicate lessons");
try{await service.DistributeAsync(principal,Guid.NewGuid(),new(employee,term),default);throw new Exception("Cross-school access accepted");}catch(TimetableProblem e) when(e.Status is 403 or 404){}
AccountSession teacher;
await using(var cmd=new SqlCommand("SELECT TOP(1) u.UserId,u.Username,r.Code,ur.UserRoleId,ur.OrganizationId,ur.SchoolId FROM security.UserAccount u JOIN people.EmployeeProfile e ON e.PersonId=u.PersonId JOIN security.UserRole ur ON ur.UserId=u.UserId JOIN security.Role r ON r.RoleId=ur.RoleId WHERE e.EmployeeId=@e AND ur.SchoolId=@s AND r.Code='teacher' AND ur.Status='active' AND u.Status='active';",c))
{cmd.Parameters.AddWithValue("@e",employee);cmd.Parameters.AddWithValue("@s",principal.SchoolId);await using var r=await cmd.ExecuteReaderAsync();if(!await r.ReadAsync())throw new Exception("No teacher account");teacher=Actor(r);}
var week=Json(await service.TeacherWeekAsync(teacher,term,default));
if(week.GetProperty("total").GetInt32()!=saved.GetProperty("total").GetInt32())throw new Exception("Teacher week does not reflect allocated quota");
try{await service.DistributeAsync(teacher,teacher.SchoolId!.Value,new(employee,term),default);throw new Exception("Teacher can allocate timetable");}catch(TimetableProblem e)when(e.Status==403){}
Console.WriteLine($"PASS: SQL preview is read-only, stale/replayed tokens rejected, second-insert failure rolls back all lessons, {expected} lessons saved atomically, school boundary enforced and teacher week reflects quota.");
