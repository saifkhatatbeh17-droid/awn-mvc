using System.Data;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.Controllers;

[ApiController, Route("api/workspace"), Authorize]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class WorkspaceController(SqlAccountStore accounts, ILogger<WorkspaceController> logger) : ControllerBase
{
    private static readonly (string Id, string Label, string Permission)[] Modules = [
        ("academic", "إعداد الهيكل الأكاديمي", "school.manage"),
        ("grading-policies", "إعداد سياسات العلامات", "grading.policies.prepare"),
        ("finance", "المالية والرسوم والأقساط", "finance.manage"),
        ("behavior", "السلوك والانضباط المدرسي", "behavior.read"),
        ("incidents", "الحوادث والمخالفات الحرجة", "incidents.read"),
        ("circulars", "التعاميم المدرسية", "circulars.read"),
        ("appointments", "المواعيد والساعات المكتبية", "appointments.manage"),
        ("payroll", "مسيرات الرواتب والصرف", "payroll.read"),
        ("contracts", "عقود الموظفين والبدلات", "contracts.read"),
        ("admissions", "القبول والتسجيل", "admissions.read"),
        ("visitors", "الاستقبال والزوار", "visitors.read"),
        ("transport", "النقل المدرسي والأسطول", "transport.read"),
        ("clinic", "العيادة والصحة المدرسية", "clinic.read"),
        ("tenancy", "إدارة المنصة والتراخيص والمؤسسات", "tenancy.read"),
        ("integrations", "استيراد وتصدير بيانات القسم", "integrations.read"),
        ("employees", "ملفات الموظفين", "profiles.employees.read"),
        ("students", "ملفات الطلاب", "profiles.students.read"),
        ("guardians", "ملفات أولياء الأمور", "profiles.guardians.read"),
        ("enrollments", "التسجيل والنقل", "enrollments.read"),
        ("family", "روابط الأسرة", "family.links.read"),
        ("teaching", "إسناد التدريس", "teaching.read"),
        ("timetable", "إعداد الجداول", "school.manage"),
        ("scopes", "نطاقات الإشراف", "supervision.assign"),
        ("staff", "دوام الموظفين", "staff.attendance.manage"),
        ("leaves", "مراجعة الإجازات", "leave.decide"),
        ("balances", "إدارة أرصدة الإجازات", "leave.balances.manage"),
        ("own-leaves", "طلباتي الشخصية", "leave.request"),
        ("own-balances", "رصيد إجازاتي", "leave.request"),
        ("profile", "ملفي الوظيفي", "employee.self.read"),
        ("own-attendance", "دوامي", "employee.self.read"),
        ("own-payslips", "كشوفات راتبي", "employee.self.read")
    ];

    [HttpGet]
    public async Task<IActionResult> Index([FromQuery] Guid? schoolId, CancellationToken cancellation)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        try
        {
            await using var c = accounts.Connect();
            await c.OpenAsync(cancellation);
            if (!await SqlPermissionGate.AllowsAsync(c, null, a, "workspace.read", cancellation))
                return Forbid();
            var selectedSchool = a.SchoolId;
            if (schoolId.HasValue)
            {
                selectedSchool = School(a, schoolId);
                await Scope(c, null, a, selectedSchool.Value, "school.read", cancellation);
            }
            var modules = new List<object>();
            foreach (var m in Modules)
                if ((m.Id == "tenancy" || selectedSchool is not null)
                    && !(a.Role == "admin" && (m.Id.StartsWith("own-", StringComparison.Ordinal) || m.Id == "profile"))
                    && await SqlPermissionGate.AllowsAsync(c, null, a, m.Permission, cancellation))
                    modules.Add(new
                    {
                        id = m.Id,
                        label = m.Label,
                        group = m.Id.StartsWith("own-", StringComparison.Ordinal) || m.Id == "profile" ? "personal" : "department"
                    });
            var schools = new List<object>();
            if (a.Role == "admin")
            {
                await using var cmd = Command(c, null, "SELECT SchoolId,Name,Status FROM core.School WHERE (@global=1 OR OrganizationId=@o) AND (@school IS NULL OR SchoolId=@school) ORDER BY Name,SchoolId;", ("@o", SqlDbType.UniqueIdentifier, a.OrganizationId), ("@school", SqlDbType.UniqueIdentifier, a.SchoolId), ("@global", SqlDbType.Bit, a.OrganizationId is null && a.SchoolId is null));
                await using var r = await cmd.ExecuteReaderAsync(cancellation);
                while (await r.ReadAsync(cancellation))
                    schools.Add(new
                    {
                        id = r.GetGuid(0),
                        name = r.GetString(1),
                        status = r.GetString(2)
                    });
            }
            return Ok(new
            {
                success = true,
                data = new
                {
                    role = a.Role,
                    portal = a.Role,
                    schoolId = selectedSchool,
                    school = a.School,
                    organization = a.Organization,
                    modules,
                    schools
                }
            });
        }
        catch (OperationProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) { logger.LogError(e, "Workspace lookup failed"); return StatusCode(503, new { success = false, message = "تعذر تحميل مساحة العمل." }); }
    }

    [HttpGet("attendance")]
    public async Task<IActionResult> OwnAttendance([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken cancellation)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        try
        {
            var school = School(a, null);
            await using var c = accounts.Connect();
            await c.OpenAsync(cancellation);
            var scope = await Scope(c, null, a, school, "employee.self.read", cancellation);
            var start = from ?? scope.Today.AddDays(-30);
            var end = to ?? scope.Today;
            if (end < start || end.DayNumber - start.DayNumber > 92)
                throw new OperationProblem(400, "اختر فترة دوام لا تتجاوز 93 يومًا.");
            var employee = await Employee(c, null, a, school, cancellation);
            var records = new List<object>();
            await using var cmd = Command(c, null, "SELECT WorkDate AS date,StatusCode AS status,ClockInAtUtc AS clockIn,ClockOutAtUtc AS clockOut FROM attendance.EmployeeAttendance WHERE SchoolId=@s AND EmployeeId=@e AND ShiftCode=N'default' AND WorkDate BETWEEN @from AND @to ORDER BY WorkDate DESC;", ("@s", SqlDbType.UniqueIdentifier, school), ("@e", SqlDbType.UniqueIdentifier, employee), ("@from", SqlDbType.Date, start.ToDateTime(TimeOnly.MinValue)), ("@to", SqlDbType.Date, end.ToDateTime(TimeOnly.MinValue)));
            await using var r = await cmd.ExecuteReaderAsync(cancellation);
            while (await r.ReadAsync(cancellation))
                records.Add(Row(r));
            return Ok(new
            {
                success = true,
                data = new
                {
                    from = start,
                    to = end,
                    records
                }
            });
        }
        catch (OperationProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) { logger.LogError(e, "Own attendance lookup failed"); return StatusCode(503, new { success = false, message = "تعذر تحميل دوامك." }); }
    }

    [HttpGet("profile")]
    public async Task<IActionResult> Profile(CancellationToken cancellation)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        try
        {
            var school = School(a, null);
            await using var c = accounts.Connect();
            await c.OpenAsync(cancellation);
            await Scope(c, null, a, school, "employee.self.read", cancellation);
            await using var cmd = Command(c, null, "SELECT e.EmployeeNumber AS code,e.EmploymentStatus AS status,e.HireDate AS hireDate,e.TerminationDate AS terminationDate,CONCAT(p.GivenName,N' ',p.FamilyName) AS name FROM people.EmployeeProfile e JOIN people.Person p ON p.PersonId=e.PersonId JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE u.UserId=@u AND e.SchoolId=@s;", ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@s", SqlDbType.UniqueIdentifier, school));
            await using var r = await cmd.ExecuteReaderAsync(cancellation);
            return Ok(new
            {
                success = true,
                data = new
                {
                    profile = await r.ReadAsync(cancellation) ? Row(r) : null
                }
            });
        }
        catch (OperationProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) { logger.LogError(e, "Own employee profile lookup failed"); return StatusCode(503, new { success = false, message = "تعذر تحميل الملف الوظيفي." }); }
    }
}
