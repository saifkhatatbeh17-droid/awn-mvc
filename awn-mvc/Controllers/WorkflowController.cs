using System.Data;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using awn_mvc.Planning;
using awn_mvc.Leaves;
using awn_mvc.Supervision;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Controllers;

[ApiController, Route("api/workflows"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class WorkflowController(PlanningService plans, LeaveService leaves, SupervisionService supervision, SqlAccountStore accounts, ILogger<WorkflowController> logger) : ControllerBase
{
    private async Task<IActionResult> Execute(Func<AccountSession, Task<object>> action, int status = 200)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        try
        {
            return StatusCode(status, new
            {
                success = true,
                data = await action(a)
            });
        }
        catch (OperationProblem e) { return StatusCode(e.Status, new { success = false, message = e.Message }); }
        catch (SqlException e) when (e.Number == 52410) { return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." }); }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and <= 52999) { return Conflict(new { success = false, message = "تعارض مع تعديل متزامن أو قاعدة عمل. لم تُحفظ العملية؛ حدّث البيانات." }); }
        catch (SqlException e) { logger.LogError(e, "School workflow operation failed"); return StatusCode(503, new { success = false, message = "تعذر تأكيد العملية. حدّث البيانات قبل إعادة المحاولة." }); }
    }
    [HttpGet("plans")] public Task<IActionResult> Plans([FromQuery] Guid? schoolId, [FromQuery] string? type, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => plans.ListAsync(a, schoolId, type, offset, limit, cancellation));
    [HttpGet("plans/{id:guid}")] public Task<IActionResult> Plan(Guid id, [FromQuery] Guid? schoolId, CancellationToken cancellation) => Execute(a => plans.GetAsync(a, schoolId, id, cancellation));
    [HttpPost("plans")] public Task<IActionResult> CreatePlan([FromQuery] Guid? schoolId, PlanInput input, CancellationToken cancellation) => Execute(a => plans.SaveAsync(a, schoolId, null, input, cancellation), 201);
    [HttpPut("plans/{id:guid}")] public Task<IActionResult> UpdatePlan(Guid id, [FromQuery] Guid? schoolId, PlanInput input, CancellationToken cancellation) => Execute(a => plans.SaveAsync(a, schoolId, id, input, cancellation));
    [HttpPost("plans/{id:guid}/decision")] public Task<IActionResult> DecidePlan(Guid id, [FromQuery] Guid? schoolId, PlanDecision input, CancellationToken cancellation) => Execute(a => plans.DecideAsync(a, schoolId, id, input, cancellation));
    [HttpPut("plans/{id:guid}/progress")] public Task<IActionResult> Progress(Guid id, [FromQuery] Guid? schoolId, ProgressInput input, CancellationToken cancellation) => Execute(a => plans.ProgressAsync(a, schoolId, id, input, cancellation));
    [HttpGet("leaves")] public Task<IActionResult> Leaves([FromQuery] Guid? schoolId, [FromQuery] int offset = 0, [FromQuery] int limit = 100, [FromQuery] bool ownOnly = false, CancellationToken cancellation = default) => Execute(a => leaves.ListAsync(a, schoolId, offset, limit, cancellation, ownOnly));
    [HttpPost("leaves")] public Task<IActionResult> CreateLeave([FromQuery] Guid? schoolId, LeaveInput input, CancellationToken cancellation) => Execute(a => leaves.CreateAsync(a, schoolId, input, cancellation), 201);
    [HttpPost("leaves/{id:guid}/decision")] public Task<IActionResult> DecideLeave(Guid id, [FromQuery] Guid? schoolId, LeaveDecisionInput input, CancellationToken cancellation) => Execute(a => leaves.DecideAsync(a, schoolId, id, input, cancellation));
    [HttpGet("covers")] public Task<IActionResult> Covers([FromQuery] Guid? schoolId, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => leaves.CoversAsync(a, schoolId, offset, limit, cancellation));
    [HttpGet("covers/candidates")] public Task<IActionResult> Candidates([FromQuery] Guid? schoolId, [FromQuery] Guid? leaveId, [FromQuery] Guid lessonId, [FromQuery] DateOnly date, CancellationToken cancellation) => Execute(a => leaves.CandidatesAsync(a, schoolId, leaveId, lessonId, date, cancellation));
    [HttpPost("covers")] public Task<IActionResult> Cover([FromQuery] Guid? schoolId, CoverInput input, CancellationToken cancellation) => Execute(a => leaves.CoverAsync(a, schoolId, input, cancellation), 201);
    [HttpPost("covers/{id:guid}/cancel")] public Task<IActionResult> CancelCover(Guid id, [FromQuery] Guid? schoolId, CoverDecisionInput input, CancellationToken cancellation) => Execute(a => leaves.CancelCoverAsync(a, schoolId, id, input, cancellation));
    [HttpGet("rubrics")] public Task<IActionResult> Rubrics([FromQuery] Guid? schoolId, CancellationToken cancellation) => Execute(a => supervision.RubricsAsync(a, schoolId, cancellation));
    [HttpPost("rubrics")] public Task<IActionResult> CreateRubric([FromQuery] Guid? schoolId, RubricInput input, CancellationToken cancellation) => Execute(a => supervision.CreateRubricAsync(a, schoolId, input, cancellation), 201);
    [HttpGet("visits")] public Task<IActionResult> Visits([FromQuery] Guid? schoolId, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(a => supervision.ListAsync(a, schoolId, offset, limit, cancellation));
    [HttpGet("visits/{id:guid}")] public Task<IActionResult> Visit(Guid id, [FromQuery] Guid? schoolId, CancellationToken cancellation) => Execute(a => supervision.GetAsync(a, schoolId, id, cancellation));
    [HttpPost("visits")] public Task<IActionResult> CreateVisit([FromQuery] Guid? schoolId, VisitInput input, CancellationToken cancellation) => Execute(a => supervision.CreateAsync(a, schoolId, input, cancellation), 201);
    [HttpPost("visits/{id:guid}/decision")] public Task<IActionResult> DecideVisit(Guid id, [FromQuery] Guid? schoolId, VisitDecisionInput input, CancellationToken cancellation) => Execute(a => supervision.DecideAsync(a, schoolId, id, input, cancellation));
    [HttpGet("options/{kind}")]
    public Task<IActionResult> Options(string kind, [FromQuery] Guid? schoolId, [FromQuery] int offset = 0, [FromQuery] int limit = 100, CancellationToken cancellation = default) => Execute(async a =>
    {
        Paging(offset, limit);
        var school = School(a, schoolId);
        await using var c = accounts.Connect();
        await c.OpenAsync(cancellation);
        if (kind is not ("employees" or "assignments"))
            throw new OperationProblem(400, "نوع المرجع غير صالح.");
        // The employee list serves both supervision and leave-balance screens (H3): either permission opens it.
        if (kind == "employees" && !await SqlPermissionGate.AllowsAsync(c, null, a, "supervision.manage", cancellation)
            && !await SqlPermissionGate.AllowsAsync(c, null, a, "leave.balances.manage", cancellation))
            throw new OperationProblem(403, "لا تملك صلاحية هذا الإجراء.");
        var scope = await Scope(c, null, a, school, kind == "employees" ? null : "plans.read", cancellation);
        var own = a.Role == "teacher" ? " AND EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@u AND u.PersonId=e.PersonId)" : "";
        var from = kind == "employees" ? "FROM people.EmployeeProfile e JOIN people.Person p ON p.PersonId=e.PersonId WHERE e.SchoolId=@s AND e.EmploymentStatus='active'" : "FROM academic.TeachingAssignment ta JOIN people.EmployeeProfile e ON e.EmployeeId=ta.EmployeeId JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN core.AcademicTerm t ON t.TermId=ta.TermId WHERE ta.SchoolId=@s AND ta.Status='active' AND t.Status IN('active','planned')" + own;
        if (a.Role == "supervisor")
            from += kind == "employees" ? " AND security.CanSupervise(@u,@s,e.EmployeeId,NULL,@today)=1" : " AND security.CanSupervise(@u,@s,ta.EmployeeId,ta.SubjectId,@today)=1";
        var fields = kind == "employees" ? "e.EmployeeId AS id,CONCAT(p.GivenName,N' ',p.FamilyName) AS name" : "ta.TeachingAssignmentId AS id,CONCAT(su.Name,N' / ',cl.Name,N' / ',t.Name) AS name";
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, a.Id), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)), ("@offset", SqlDbType.Int, offset), ("@limit", SqlDbType.Int, limit) };
        await using var count = Command(c, null, "SELECT COUNT(*) " + from, ps);
        var total = Convert.ToInt32(await count.ExecuteScalarAsync(cancellation));
        var records = new List<object>();
        await using (var cmd = Command(c, null, "SELECT " + fields + " " + from + " ORDER BY name,id OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;", ps))
        await using (var r = await cmd.ExecuteReaderAsync(cancellation))
            while (await r.ReadAsync(cancellation))
                records.Add(Row(r));
        return new
        {
            records,
            total,
            offset,
            limit
        };
    });
    [HttpPost("visits/{id:guid}/read")] public Task<IActionResult> ReadVisit(Guid id,[FromQuery] Guid? schoolId,CancellationToken cancellation) => Execute(a=>supervision.ReadVisit(a,schoolId,id,cancellation));
    [HttpGet("supervision-scopes")] public Task<IActionResult> Scopes([FromQuery] Guid? schoolId, CancellationToken cancellation) => Execute(a => supervision.ScopesAsync(a, schoolId, cancellation));
    [HttpPost("supervision-scopes")] public Task<IActionResult> CreateScope([FromQuery] Guid? schoolId, SupervisionScopeInput input, CancellationToken cancellation) => Execute(a => supervision.CreateScopeAsync(a, schoolId, input, cancellation), 201);
    [HttpPost("supervision-scopes/{id:guid}/revoke")] public Task<IActionResult> RevokeScope(Guid id, [FromQuery] Guid? schoolId, RevokeScopeInput input, CancellationToken cancellation) => Execute(a => supervision.RevokeScopeAsync(a, schoolId, id, input, cancellation)); [HttpGet("leave-balances")] public Task<IActionResult> Balances([FromQuery] Guid? schoolId, [FromQuery] int offset = 0, [FromQuery] int limit = 100, [FromQuery] bool ownOnly = false, [FromQuery] bool? current = null, CancellationToken cancellation = default) => Execute(a => leaves.BalancesAsync(a, schoolId, offset, limit, cancellation, ownOnly, current));
    [HttpGet("leave-balances/renewal")] public Task<IActionResult> Renewal([FromQuery] Guid? schoolId, CancellationToken cancellation) => Execute(a => leaves.RenewalAsync(a, schoolId, cancellation));
    [HttpPost("leave-balances/renewal")] public Task<IActionResult> Renew([FromQuery] Guid? schoolId, LeaveRenewalInput input, CancellationToken cancellation) => Execute(a => leaves.RenewAsync(a, schoolId, input, cancellation), 201);
    [HttpPost("leave-balances")] public Task<IActionResult> CreateBalance([FromQuery] Guid? schoolId, LeaveBalanceInput input, CancellationToken cancellation) => Execute(a => leaves.SaveBalanceAsync(a, schoolId, null, input, cancellation), 201);
    [HttpPut("leave-balances/{id:guid}")] public Task<IActionResult> UpdateBalance(Guid id, [FromQuery] Guid? schoolId, LeaveBalanceInput input, CancellationToken cancellation) => Execute(a => leaves.SaveBalanceAsync(a, schoolId, id, input, cancellation));
}
