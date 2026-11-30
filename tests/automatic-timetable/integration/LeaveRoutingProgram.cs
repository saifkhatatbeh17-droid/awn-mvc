using System.Text.Json;
using awn_mvc.Authentication;
using awn_mvc.Leaves;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;

var connection = Environment.GetEnvironmentVariable("AutoTimetableQA")
    ?? throw new Exception("Isolated clone required");
if (!System.Text.RegularExpressions.Regex.IsMatch(new SqlConnectionStringBuilder(connection).InitialCatalog,
    @"^Awn_(AutoScheduleQA_\d{14}|AcademicQA_\d{8}_\d{6})_[a-f0-9]{6}$"))
    throw new Exception("QA clone required");
await using var c = new SqlConnection(connection);
await c.OpenAsync();

async Task<AccountSession> Actor(string role, Guid? school = null)
{
    await using var q = new SqlCommand("""
        SELECT TOP(1) u.UserId,u.Username,ur.UserRoleId,ur.OrganizationId,ur.SchoolId
        FROM security.UserAccount u JOIN security.UserRole ur ON ur.UserId=u.UserId
        JOIN security.Role r ON r.RoleId=ur.RoleId
        WHERE r.Code=@role AND u.Status='active' AND ur.Status='active'
         AND(@s IS NULL OR ur.SchoolId=@s)
        ORDER BY CASE WHEN ur.SchoolId IS NULL AND ur.OrganizationId IS NULL THEN 0 ELSE 1 END,u.Username;
        """, c);
    q.Parameters.AddWithValue("@role", role);
    q.Parameters.AddWithValue("@s", (object?)school ?? DBNull.Value);
    await using var r = await q.ExecuteReaderAsync();
    if (!await r.ReadAsync()) throw new Exception("Missing role fixture " + role);
    return new(r.GetGuid(0), r.GetString(1), r.GetString(1), role, role,
        r.GetGuid(2), r.IsDBNull(3) ? null : r.GetGuid(3),
        r.IsDBNull(4) ? null : r.GetGuid(4), null, null, "");
}

var principal = await Actor("principal");
var school = principal.SchoolId!.Value;
var admin = await Actor("admin");
var teacher = await Actor("teacher", school);
if (admin.SchoolId is not null || admin.OrganizationId is not null)
    throw new Exception("The notification test requires a global administrator");

foreach (var employee in new[] { principal, teacher })
{
    await using var q = new SqlCommand("""
        INSERT people.EmployeeProfile(SchoolId,PersonId,EmployeeNumber,EmploymentStatus)
        SELECT @s,u.PersonId,@number,'active' FROM security.UserAccount u
        WHERE u.UserId=@u AND NOT EXISTS(
         SELECT 1 FROM people.EmployeeProfile e WHERE e.SchoolId=@s AND e.PersonId=u.PersonId);
        """, c);
    q.Parameters.AddWithValue("@s", school);
    q.Parameters.AddWithValue("@u", employee.Id);
    q.Parameters.AddWithValue("@number", "LEAVE-ROUTE-QA-" + employee.Role);
    await q.ExecuteNonQueryAsync();
}

var config = new ConfigurationBuilder()
    .AddInMemoryCollection(new Dictionary<string, string?> { { "ConnectionStrings:Awn", connection } }).Build();
var service = new LeaveService(new SqlAccountStore(config, new PasswordHasher<Account>()));
var tag = "LEAVE-ROUTING-" + Guid.NewGuid();
var date = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(120);

async Task<Guid> Create(AccountSession actor, bool departure, int offset)
{
    var result = JsonSerializer.SerializeToElement(await service.CreateAsync(actor, school,
        new(departure ? "departure" : "personal", date.AddDays(offset), date.AddDays(offset),
            departure ? new TimeOnly(9, 0) : null, departure ? new TimeOnly(10, 0) : null,
            tag + offset, null), default));
    return result.GetProperty("id").GetGuid();
}

async Task<string> Revision(Guid id)
{
    await using var q = new SqlCommand("SELECT RowVersion FROM attendance.LeaveRequest WHERE LeaveRequestId=@id", c);
    q.Parameters.AddWithValue("@id", id);
    return Convert.ToBase64String((byte[])(await q.ExecuteScalarAsync())!);
}

async Task<string> Route(Guid id)
{
    await using var q = new SqlCommand("SELECT ReviewRoleCode FROM attendance.LeaveRequest WHERE LeaveRequestId=@id", c);
    q.Parameters.AddWithValue("@id", id);
    return (string)(await q.ExecuteScalarAsync())!;
}

async Task<int> Notices(Guid user, string title = "طلب إجازة / مغادرة بانتظار قرارك")
{
    await using var q = new SqlCommand("""
        SELECT COUNT(*) FROM learning.Notification
        WHERE SchoolId=@s AND RecipientUserId=@u AND Title=@title
        """, c);
    q.Parameters.AddWithValue("@s", school);
    q.Parameters.AddWithValue("@u", user);
    q.Parameters.AddWithValue("@title", title);
    return Convert.ToInt32(await q.ExecuteScalarAsync());
}

var beforePrincipal = await Notices(principal.Id);
var beforeAdmin = await Notices(admin.Id);
var leave = await Create(principal, false, 0);
var departure = await Create(principal, true, 1);
if (await Route(leave) != "admin" || await Route(departure) != "admin")
    throw new Exception("Principal requests not routed to admin");
if (await Notices(principal.Id) != beforePrincipal || await Notices(admin.Id) != beforeAdmin + 2)
    throw new Exception("Principal requests did not notify the global administrator");

try
{
    await service.DecideAsync(principal, school, leave,
        new("approved", await Revision(leave), "QA principal decision"), default);
    throw new Exception("Principal decision accepted for an admin-routed request");
}
catch (OperationProblem e) when (e.Status == 403) { }

var beforeDecisionNotices = await Notices(principal.Id, "قرار طلب الإجازة / المغادرة");
await service.DecideAsync(admin, school, leave,
    new("approved", await Revision(leave), "Admin approval"), default);
await service.DecideAsync(admin, school, departure,
    new("rejected", await Revision(departure), "Admin rejection"), default);
if (await Notices(principal.Id, "قرار طلب الإجازة / المغادرة") != beforeDecisionNotices + 2)
    throw new Exception("Principal did not receive both admin decisions");

var list = JsonSerializer.SerializeToElement(await service.ListAsync(principal, school, 0, 200, default));
if (list.GetProperty("records").EnumerateArray().Any(r => r.GetProperty("id").GetGuid() == leave))
    throw new Exception("Admin-only request appears in the principal review queue");
var own = JsonSerializer.SerializeToElement(await service.ListAsync(principal, school, 0, 200, default, true));
if (!own.GetProperty("records").EnumerateArray().Any(r =>
    r.GetProperty("id").GetGuid() == leave && r.GetProperty("status").GetString() == "approved"))
    throw new Exception("Principal cannot follow the admin decision");
var adminQueue = JsonSerializer.SerializeToElement(await service.ListAsync(admin, school, 0, 200, default));
if (!adminQueue.GetProperty("records").EnumerateArray().Any(r => r.GetProperty("id").GetGuid() == departure))
    throw new Exception("Admin cannot access the requested school's review queue");
var ordinary = await Create(teacher, false, 2);
if (await Route(ordinary) != "principal") throw new Exception("Teacher routing changed");
await service.DecideAsync(principal, school, ordinary,
    new("rejected", await Revision(ordinary), "Principal reviews teacher leave"), default);

// A person cannot approve their own request by switching to an admin grant.
Guid selfGrant;
await using (var q = new SqlCommand("""
    DECLARE @grant uniqueidentifier=NEWID();
    INSERT security.UserRole(UserRoleId,UserId,RoleId,ValidFrom)
    SELECT @grant,@u,RoleId,DATEADD(day,-1,SYSUTCDATETIME()) FROM security.Role WHERE Code='admin';
    INSERT security.UserRoleDepartment(UserRoleId,DepartmentCode) VALUES(@grant,'all');
    SELECT @grant;
    """, c))
{
    q.Parameters.AddWithValue("@u", principal.Id);
    selfGrant = (Guid)(await q.ExecuteScalarAsync())!;
}
try
{
    var selfAdmin = principal with
    {
        Role = "admin", SqlRole = "admin", GrantId = selfGrant,
        SchoolId = null, OrganizationId = null
    };
    var ownRequest = await Create(principal, false, 3);
    try
    {
        await service.DecideAsync(selfAdmin, school, ownRequest,
            new("approved", await Revision(ownRequest), "QA self approval through another grant"), default);
        throw new Exception("Same-person self approval accepted");
    }
    catch (OperationProblem e) when (e.Status == 403 && e.Message.Contains("طلبك الشخصي")) { }
}
finally
{
    await using var q = new SqlCommand("DELETE security.UserRoleDepartment WHERE UserRoleId=@grant;DELETE security.UserRole WHERE UserRoleId=@grant", c);
    q.Parameters.AddWithValue("@grant", selfGrant);
    await q.ExecuteNonQueryAsync();
}

// A deny on the receiving admin grant must also prevent review notifications.
DateTime denyFrom;
await using (var q = new SqlCommand("""
    INSERT security.RolePermissionScope(UserRoleId,PermissionId,Effect,Reason,ValidFrom,GrantedByUserId)
    OUTPUT inserted.ValidFrom
    SELECT @grant,PermissionId,'deny',N'Leave route QA notification exclusion',DATEADD(second,-1,SYSUTCDATETIME()),@actor
    FROM security.Permission WHERE Code='leave.decide';
    """, c))
{
    q.Parameters.AddWithValue("@grant", admin.GrantId);
    q.Parameters.AddWithValue("@actor", admin.Id);
    denyFrom = (DateTime)(await q.ExecuteScalarAsync())!;
}
try
{
    var before = await Notices(admin.Id);
    await Create(principal, false, 4);
    if (await Notices(admin.Id) != before) throw new Exception("Permission-denied admin received a notification");
}
finally
{
    await using var q = new SqlCommand("""
        DELETE ps FROM security.RolePermissionScope ps JOIN security.Permission p ON p.PermissionId=ps.PermissionId
        WHERE ps.UserRoleId=@grant AND ps.ValidFrom=@from AND p.Code='leave.decide'
        """, c);
    q.Parameters.AddWithValue("@grant", admin.GrantId);
    q.Parameters.AddWithValue("@from", denyFrom);
    await q.ExecuteNonQueryAsync();
}

Console.WriteLine("PASS: principal requests reach global admin, admin approves/rejects, principal follows own decisions, teacher requests stay with principal, queues are separated, same-person self approval and denied reviewer notifications are blocked.");
