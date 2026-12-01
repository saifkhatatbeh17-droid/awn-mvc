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
    private static readonly (string Id, string Label, string Permission, string Department)[] Modules = [
        ("academic", "تهيئة السنة الدراسية والشعب", "school.manage", "admissions"),
        ("timetable-setup", "أوقات الحصص والقاعات", "school.manage", "admissions"),
        ("enrollments", "تسكين الطلاب في الشعب", "enrollments.read", "admissions"),
        ("grading-policies", "سياسات توزيع العلامات", "grading.policies.prepare", "admissions"),
        ("year-end", "نهاية السنة والترفيع", "yearend.prepare", "admissions"),
        ("admissions", "طلبات القبول الجديدة", "admissions.read", "admissions"),
        ("students", "ملفات الطلاب", "profiles.students.read", "admissions"),
        ("guardians", "ملفات أولياء الأمور", "profiles.guardians.read", "admissions"),
        ("family", "ربط الطلاب بأولياء الأمور", "family.links.read", "admissions"),
        ("finance", "أقساط الطلاب ومدخولات المدرسة", "finance.manage", "finance"),
        ("payroll", "رواتب الموظفين ومسيرات الصرف", "payroll.read", "finance"),
        ("employees", "ملفات الموظفين والكادر", "profiles.employees.read", "hr"),
        ("contracts", "عقود الموظفين والبدلات", "contracts.read", "hr"),
        ("leaves", "إجازات الإدارة", "leave.decide", "hr"),
        ("balances", "أرصدة الإجازات", "leave.balances.manage", "hr"),
        ("transport", "النقل المدرسي والأسطول", "transport.read", "services"),
        ("clinic", "العيادة والصحة المدرسية", "clinic.read", "services"),
        ("tenancy", "المؤسسات والفروع والتراخيص", "tenancy.read", "platform")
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
            var allowed = await SqlPermissionGate.AllowedAsync(c, null, a, Modules.Select(m => m.Permission).Distinct().ToArray(), cancellation);
            // An admin sees only the modules of its departments. A department may read another's data
            // (payroll reads contracts), but the other department's module stays out of its workspace.
            var departments = await SqlPermissionGate.DepartmentsAsync(c, null, a, cancellation);
            bool InDepartment(string department) => a.SqlRole != "admin" || departments.Contains("all") || departments.Contains(department);
            // Platform administration is organisation-wide: it must open before the first school exists.
            foreach (var m in Modules)
                if (allowed.Contains(m.Permission) && InDepartment(m.Department) && (selectedSchool is not null || m.Id == "tenancy"))
                    modules.Add(new
                    {
                        id = m.Id,
                        label = m.Label,
                        group = "department",
                        department = m.Department
                    });
            var schools = new List<object>();
            if (a.Role == "admin")
            {
                await using var cmd = Command(c, null, "SELECT SchoolId,Name,Status,TimeZoneId FROM core.School WHERE (@global=1 OR OrganizationId=@o) AND (@school IS NULL OR SchoolId=@school) ORDER BY Name,SchoolId;", ("@o", SqlDbType.UniqueIdentifier, a.OrganizationId), ("@school", SqlDbType.UniqueIdentifier, a.SchoolId), ("@global", SqlDbType.Bit, a.OrganizationId is null && a.SchoolId is null));
                await using var r = await cmd.ExecuteReaderAsync(cancellation);
                while (await r.ReadAsync(cancellation))
                    schools.Add(new
                    {
                        id = r.GetGuid(0),
                        name = r.GetString(1),
                        status = r.GetString(2),
                        timeZoneId = r.GetString(3)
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
                    departments = departments.Order(StringComparer.Ordinal).ToArray(),
                    schools
                }
            });
        }
        catch (OperationProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) { logger.LogError(e, "Workspace lookup failed"); return StatusCode(503, new { success = false, message = "تعذر تحميل مساحة العمل." }); }
    }

    // The numbers a department works from today. Each one is shown only to an admin in its department
    // (migration 070) who also holds its read permission; "todo" marks the ones that wait for someone's action.
    private static readonly (string Department, string Id, string Label, string Permission, string View, bool Todo, string Sql)[] Metrics = [
        ("admissions", "applications.waiting", "طلبات قبول بانتظار القرار", "admissions.read", "admissions", true,
            "SELECT COUNT(*),NULL FROM admissions.Application WHERE SchoolId=@s AND Status IN('submitted','under_review')"),
        ("admissions", "applications.accepted", "مقبولون بانتظار التسجيل في شعبة", "admissions.read", "admissions", true,
            "SELECT COUNT(*),NULL FROM admissions.Application WHERE SchoolId=@s AND Status='accepted'"),
        ("admissions", "visitors.inside", "زوار داخل المدرسة الآن", "visitors.read", "admissions", false,
            "SELECT COUNT(*),NULL FROM operations.VisitorLog WHERE SchoolId=@s AND DepartedAtUtc IS NULL AND ArrivedAtUtc>=@dayStart AND ArrivedAtUtc<@dayEnd"),
        ("admissions", "students.enrolled", "طلاب مسجلون في الشعب", "enrollments.read", "enrollments", false,
            "SELECT COUNT(*),NULL FROM people.StudentEnrollment WHERE SchoolId=@s AND Status='active' AND StartDate<=@today AND (EndDate IS NULL OR EndDate>=@today)"),
        ("admissions", "sections.active", "شعب فعّالة هذا العام", "academic.read", "academic", false,
            "SELECT COUNT(*),NULL FROM academic.ClassSection c JOIN core.SchoolYear y ON y.SchoolYearId=c.SchoolYearId WHERE c.SchoolId=@s AND c.Status='active' AND y.StartDate<=@today AND y.EndDate>=@today"),
        ("finance", "installments.overdue", "أقساط متأخرة عن موعدها", "finance.read", "finance", true,
            "SELECT COUNT(*),NULL FROM finance.Installment WHERE SchoolId=@s AND Status IN('due','partially_paid') AND DueDate<@today"),
        // Approval needs a second person: what someone else asked for waits for this viewer,
        // what the viewer prepared waits for a colleague (the same rule the payroll page applies).
        ("finance", "approvals.pending", "طلبات مالية بانتظار اعتمادك", "finance.approve", "finance", true,
            "SELECT COUNT(*),NULL FROM finance.ApprovalRequest WHERE SchoolId=@s AND Status='pending' AND RequestedByUserId<>@viewer"),
        ("finance", "payroll.submitted", "مسيرات رواتب بانتظار اعتمادك", "payroll.manage", "payroll", true,
            "SELECT COUNT(*),NULL FROM hr.PayrollRun pr WHERE pr.SchoolId=@s AND pr.Status='submitted' AND hr.IsPayrollPreparer(@s,pr.PayrollRunId,@viewer)=0"),
        ("finance", "payroll.mine", "مسيرات أعددتها بانتظار اعتماد زميل", "payroll.read", "payroll", false,
            "SELECT COUNT(*),NULL FROM hr.PayrollRun pr WHERE pr.SchoolId=@s AND pr.Status='submitted' AND hr.IsPayrollPreparer(@s,pr.PayrollRunId,@viewer)=1"),
        ("finance", "payments.today", "مقبوضات اليوم", "finance.read", "finance", false,
            "SELECT COUNT(*),SUM(Amount) FROM finance.Payment WHERE SchoolId=@s AND Status IN('settled','partially_refunded') AND SettledAtUtc>=@dayStart AND SettledAtUtc<@dayEnd"),
        ("hr", "employees.active", "موظفون على رأس عملهم", "profiles.employees.read", "employees", false,
            "SELECT COUNT(*),NULL FROM people.EmployeeProfile WHERE SchoolId=@s AND EmploymentStatus='active'"),
        ("hr", "leaves.today", "موظفون في إجازة اليوم", "leave.decide", "leaves", false,
            "SELECT COUNT(DISTINCT EmployeeId),NULL FROM attendance.LeaveRequest WHERE SchoolId=@s AND Status='approved' AND @today BETWEEN StartDate AND EndDate"),
        ("hr", "leaves.waiting", "طلبات إجازة بانتظار القرار", "leave.decide", "leaves", true,
            "SELECT COUNT(*),NULL FROM attendance.LeaveRequest WHERE SchoolId=@s AND Status='submitted' AND ReviewRoleCode='admin'"),
        ("hr", "contracts.ending", "عقود تنتهي خلال 30 يوماً", "contracts.read", "contracts", true,
            "SELECT COUNT(*),NULL FROM hr.EmploymentContract WHERE SchoolId=@s AND Status='active' AND EndDate BETWEEN @today AND DATEADD(day,30,@today)"),
        ("hr", "contracts.missing", "موظفون بلا عقد عمل فعّال", "contracts.read", "contracts", true,
            "SELECT COUNT(*),NULL FROM people.EmployeeProfile e WHERE e.SchoolId=@s AND e.EmploymentStatus='active' AND NOT EXISTS(SELECT 1 FROM hr.EmploymentContract c WHERE c.SchoolId=e.SchoolId AND c.EmployeeId=e.EmployeeId AND c.Status='active')"),
        ("hr", "balances.missing", "موظفون بلا رصيد إجازات لهذه السنة", "leave.balances.manage", "balances", true,
            "SELECT COUNT(*),NULL FROM people.EmployeeProfile e WHERE e.SchoolId=@s AND e.EmploymentStatus='active' AND NOT EXISTS(SELECT 1 FROM attendance.LeaveEntitlement l WHERE l.SchoolId=e.SchoolId AND l.EmployeeId=e.EmployeeId AND @today BETWEEN l.PeriodStart AND l.PeriodEnd)"),
        ("services", "transport.riders", "طلاب مشتركون في النقل", "transport.read", "transport", false,
            "SELECT COUNT(*),NULL FROM transport.TransportEnrollment WHERE SchoolId=@s AND Status='active' AND ValidFrom<=@today AND (ValidTo IS NULL OR ValidTo>=@today)"),
        ("services", "vehicles.active", "حافلات في الخدمة", "transport.read", "transport", false,
            "SELECT COUNT(*),NULL FROM transport.Vehicle WHERE SchoolId=@s AND Status='active'"),
        ("services", "vehicles.maintenance", "حافلات في الصيانة", "transport.read", "transport", true,
            "SELECT COUNT(*),NULL FROM transport.Vehicle WHERE SchoolId=@s AND Status='maintenance'"),
        ("services", "clinic.week", "زيارات العيادة آخر 7 أيام", "clinic.read", "clinic", false,
            "SELECT COUNT(*),NULL FROM health.ClinicEncounter WHERE SchoolId=@s AND OccurredAtUtc>=DATEADD(day,-6,@dayStart) AND OccurredAtUtc<@dayEnd"),
        ("services", "runs.today", "رحلات النقل اليوم", "transport.read", "transport", false,
            "SELECT COUNT(*),NULL FROM transport.RouteRun WHERE SchoolId=@s AND RunDate=@today AND Status<>'cancelled'"),
        ("services", "clinic.today", "زيارات العيادة اليوم", "clinic.read", "clinic", false,
            "SELECT COUNT(*),NULL FROM health.ClinicEncounter WHERE SchoolId=@s AND OccurredAtUtc>=@dayStart AND OccurredAtUtc<@dayEnd")
    ];

    [HttpGet("summary")]
    public async Task<IActionResult> Summary([FromQuery] Guid? schoolId, CancellationToken cancellation)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        try
        {
            var school = School(a, schoolId);
            await using var c = accounts.Connect();
            await c.OpenAsync(cancellation);
            var scope = await Scope(c, null, a, school, "workspace.read", cancellation);
            var departments = await SqlPermissionGate.DepartmentsAsync(c, null, a, cancellation);
            bool InDepartment(string department) => a.SqlRole != "admin" || departments.Contains("all") || departments.Contains(department);
            var allowed = await SqlPermissionGate.AllowedAsync(c, null, a, Metrics.Select(m => m.Permission).Distinct().ToArray(), cancellation);
            // The school's day, in UTC, for the counts that happen "today".
            string zone;
            await using (var z = Command(c, null, "SELECT TimeZoneId FROM core.School WHERE SchoolId=@s;", ("@s", SqlDbType.UniqueIdentifier, school)))
                zone = (string)(await z.ExecuteScalarAsync(cancellation))!;
            var tz = TimeZoneInfo.FindSystemTimeZoneById(zone);
            var dayStart = TimeZoneInfo.ConvertTimeToUtc(scope.Today.ToDateTime(TimeOnly.MinValue), tz);
            var dayEnd = TimeZoneInfo.ConvertTimeToUtc(scope.Today.AddDays(1).ToDateTime(TimeOnly.MinValue), tz);
            var metrics = new List<object>();
            foreach (var m in Metrics)
            {
                if (!InDepartment(m.Department) || !allowed.Contains(m.Permission))
                    continue;
                await using var cmd = Command(c, null, m.Sql + ";", ("@s", SqlDbType.UniqueIdentifier, school), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)),
                    ("@dayStart", SqlDbType.DateTime2, dayStart), ("@dayEnd", SqlDbType.DateTime2, dayEnd), ("@viewer", SqlDbType.UniqueIdentifier, a.Id));
                await using var r = await cmd.ExecuteReaderAsync(cancellation);
                await r.ReadAsync(cancellation);
                metrics.Add(new
                {
                    department = m.Department,
                    id = m.Id,
                    label = m.Label,
                    view = m.View,
                    todo = m.Todo,
                    count = r.GetInt32(0),
                    amount = r.IsDBNull(1) ? (decimal?)null : r.GetDecimal(1)
                });
            }
            return Ok(new { success = true, data = new { schoolId = school, today = scope.Today, metrics } });
        }
        catch (OperationProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) { logger.LogError(e, "Workspace summary failed"); return StatusCode(503, new { success = false, message = "تعذر تحميل ملخص اليوم." }); }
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
