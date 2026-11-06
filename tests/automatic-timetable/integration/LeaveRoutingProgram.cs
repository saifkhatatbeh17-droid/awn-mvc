using System.Text.Json;
using awn_mvc.Authentication;
using awn_mvc.Leaves;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
var connection=Environment.GetEnvironmentVariable("AutoTimetableQA")??throw new Exception("Isolated clone required");
if(!new SqlConnectionStringBuilder(connection).InitialCatalog.StartsWith("Awn_AutoScheduleQA_"))throw new Exception("QA clone required");
await using var c=new SqlConnection(connection);await c.OpenAsync();
async Task<AccountSession> Actor(string role,Guid? school=null){await using var q=new SqlCommand("SELECT TOP(1) u.UserId,u.Username,ur.UserRoleId,ur.OrganizationId,ur.SchoolId FROM security.UserAccount u JOIN security.UserRole ur ON ur.UserId=u.UserId JOIN security.Role r ON r.RoleId=ur.RoleId WHERE r.Code=@role AND u.Status='active' AND ur.Status='active' AND(@s IS NULL OR ur.SchoolId=@s) ORDER BY u.Username;",c);q.Parameters.AddWithValue("@role",role);q.Parameters.AddWithValue("@s",(object?)school??DBNull.Value);await using var r=await q.ExecuteReaderAsync();if(!await r.ReadAsync())throw new Exception("Missing role fixture "+role);return new(r.GetGuid(0),r.GetString(1),r.GetString(1),role,role,r.GetGuid(2),r.IsDBNull(3)?null:r.GetGuid(3),r.GetGuid(4),null,null,"");}
var principal=await Actor("principal");var school=principal.SchoolId!.Value;var hr=await Actor("hr_officer",school);var teacher=await Actor("teacher",school);
await using(var q=new SqlCommand("INSERT people.EmployeeProfile(SchoolId,PersonId,EmployeeNumber,EmploymentStatus) SELECT @s,u.PersonId,N'LEAVE-ROUTE-QA','active' FROM security.UserAccount u WHERE u.UserId=@u AND NOT EXISTS(SELECT 1 FROM people.EmployeeProfile e WHERE e.SchoolId=@s AND e.PersonId=u.PersonId);",c)){q.Parameters.AddWithValue("@s",school);q.Parameters.AddWithValue("@u",principal.Id);await q.ExecuteNonQueryAsync();}
var config=new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{{"ConnectionStrings:Awn",connection}}).Build();var service=new LeaveService(new SqlAccountStore(config,new PasswordHasher<Account>()));
var tag="LEAVE-ROUTING-"+Guid.NewGuid();var date=DateOnly.FromDateTime(DateTime.UtcNow).AddDays(120);
async Task<Guid> Create(AccountSession actor,bool departure,int offset){var result=JsonSerializer.SerializeToElement(await service.CreateAsync(actor,school,new(departure?"departure":"personal",date.AddDays(offset),date.AddDays(offset),departure?new TimeOnly(9,0):null,departure?new TimeOnly(10,0):null,tag+offset,null),default));return result.GetProperty("id").GetGuid();}
async Task<string> Revision(Guid id){await using var q=new SqlCommand("SELECT RowVersion FROM attendance.LeaveRequest WHERE LeaveRequestId=@id",c);q.Parameters.AddWithValue("@id",id);return Convert.ToBase64String((byte[])(await q.ExecuteScalarAsync())!);}
async Task<string> Route(Guid id){await using var q=new SqlCommand("SELECT ReviewRoleCode FROM attendance.LeaveRequest WHERE LeaveRequestId=@id",c);q.Parameters.AddWithValue("@id",id);return (string)(await q.ExecuteScalarAsync())!;}
async Task<int> Notices(Guid user){await using var q=new SqlCommand("SELECT COUNT(*) FROM learning.Notification WHERE SchoolId=@s AND RecipientUserId=@u AND Title=N'طلب إجازة / مغادرة بانتظار قرارك'",c);q.Parameters.AddWithValue("@s",school);q.Parameters.AddWithValue("@u",user);return Convert.ToInt32(await q.ExecuteScalarAsync());}
var beforePrincipal=await Notices(principal.Id);var beforeHr=await Notices(hr.Id);
var leave=await Create(principal,false,0);var departure=await Create(principal,true,1);
if(await Route(leave)!="hr_officer"||await Route(departure)!="hr_officer")throw new Exception("Principal requests not routed to HR");
if(await Notices(principal.Id)!=beforePrincipal||await Notices(hr.Id)!=beforeHr+2)throw new Exception("Principal requests did not notify only HR reviewers");
var revision=await Revision(leave);
try{await service.DecideAsync(principal,school,leave,new("approved",revision,"QA self approval"),default);throw new Exception("Principal decision accepted");}catch(OperationProblem e)when(e.Status==403){}
await service.DecideAsync(hr,school,leave,new("approved",revision,"HR approval"),default);
await service.DecideAsync(hr,school,departure,new("rejected",await Revision(departure),"HR rejection"),default);
var list=JsonSerializer.SerializeToElement(await service.ListAsync(principal,school,0,200,default));if(list.GetProperty("records").EnumerateArray().Any(r=>r.GetProperty("id").GetGuid()==leave))throw new Exception("HR-only request appears in principal review queue");
var own=JsonSerializer.SerializeToElement(await service.ListAsync(principal,school,0,200,default,true));if(!own.GetProperty("records").EnumerateArray().Any(r=>r.GetProperty("id").GetGuid()==leave&&r.GetProperty("status").GetString()=="approved"))throw new Exception("Principal cannot follow HR decision");
var ordinary=await Create(teacher,false,2);if(await Route(ordinary)!="principal")throw new Exception("Teacher routing changed");
Console.WriteLine("PASS: principal leave/departure routed to HR, principal decision denied, HR approve/reject succeeds, own tracking works, principal review queue excludes HR requests and teacher routing stays principal.");
