using awn_mvc.Authentication;
using awn_mvc.HR;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/payroll/{school:guid}"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class PayrollController(PayrollService service, ILogger<PayrollController> logger) : ControllerBase
{
    private async Task<IActionResult> Execute(Func<AccountSession, Task<object>> action, int successStatus = 200)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession a)
            return Unauthorized();
        try
        {
            var data = await action(a);
            return StatusCode(successStatus, new
            {
                success = true,
                data
            });
        }
        catch (OperationProblem e)
        {
            return StatusCode(e.Status, new { success = false, message = e.Message });
        }
        catch (SqlException e) when (e.Number == 52410)
        {
            return StatusCode(403, new { success = false, message = "ترخيص المؤسسة لا يسمح بهذا الإجراء." });
        }
        catch (SqlException e) when (e.Number == 52406)
        {
            return StatusCode(403, new { success = false, message = "صلاحيات حسابك لا تسمح بإدارة مسيرات الرواتب." });
        }
        catch (SqlException e) when (e.Number == 52407)
        {
            return Conflict(new { success = false, message = "يجب أن يكون مسير الرواتب مقدماً للاعتماد (Submitted) أولاً." });
        }
        catch (SqlException e) when (e.Number == 52408)
        {
            return Conflict(new { success = false, message = "مسير الرواتب لا يحتوي على أي بنود أو موظفين." });
        }
        catch (SqlException e) when (e.Number == 52409)
        {
            return Conflict(new { success = false, message = "يتطلب صرف الرواتب أن يكون المسير معتمداً وموثقاً مسبقاً." });
        }
        catch (SqlException e) when (e.Number == 52205)
        {
            return Conflict(new { success = false, message = "تعارض في رمز عملة بنود الرواتب مع عملة المسير." });
        }
        catch (SqlException e) when (e.Number == 52300)
        {
            return Conflict(new { success = false, message = "لا يمكن تعديل بنود مسير رواتب معتمد أو مصروف؛ السجلات مجمدة نظامياً." });
        }
        catch (SqlException e) when (e.Number == 52301)
        {
            return Conflict(new { success = false, message = "الفترة المحاسبية وهوية مسير الرواتب المعتمد مجمدة ولا يمكن تعديلها." });
        }
        catch (SqlException e) when (e.Number == 53110)
        {
            return StatusCode(403, new { success = false, message = "لا يجوز لمن أنشأ المسير أو احتسبه أو قدّمه أن يعتمده. يعتمده مسؤول آخر." });
        }
        catch (SqlException e) when (e.Number is >= 53100 and <= 53199)
        {
            // The database's own text is English and internal; the person gets a plain refusal.
            logger.LogWarning(e, "Payroll rule refused");
            return Conflict(new { success = false, message = "رُفضت العملية لأنها تخالف قواعد مسير الرواتب في حالته الحالية. حدّث البيانات وأعد المحاولة." });
        }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and <= 52999)
        {
            logger.LogWarning(e, "Payroll conflict");
            return Conflict(new { success = false, message = "تعارض مع تعديل متزامن أو قيد قائم. حدّث البيانات وأعد المحاولة." });
        }
        catch (SqlException e)
        {
            logger.LogError(e, "Payroll operation failed");
            return StatusCode(503, new { success = false, message = "تعذر إكمال العملية في خدمة الرواتب والموارد البشرية. حاول لاحقاً." });
        }
    }

    // 1. Contracts
    [HttpGet("contracts")]
    public Task<IActionResult> Contracts(
        Guid school,
        [FromQuery] string? status,
        [FromQuery] Guid? employeeId,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetContracts(a, school, status, employeeId, offset, limit, cancellation));

    [HttpGet("contracts/{id:guid}")]
    public Task<IActionResult> Contract(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.GetContract(a, school, id, cancellation));

    [HttpPost("contracts")]
    public Task<IActionResult> SaveContract(Guid school, ContractInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveContract(a, school, input, cancellation), 201);

    // 2. Salary Components
    [HttpGet("components")]
    public Task<IActionResult> SalaryComponents(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetSalaryComponents(a, school, cancellation));

    [HttpPost("components")]
    public Task<IActionResult> SaveSalaryComponent(Guid school, SalaryComponentInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveSalaryComponent(a, school, input, cancellation), 201);

    [HttpGet("employees")]
    public Task<IActionResult> PayrollEmployees(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetPayrollEmployees(a, school, cancellation));

    [HttpGet("employees/{employeeId:guid}/components")]
    public Task<IActionResult> EmployeeSalaryComponents(Guid school, Guid employeeId, CancellationToken cancellation) =>
        Execute(a => service.GetEmployeeSalaryComponents(a, school, employeeId, cancellation));

    [HttpPost("employees/{employeeId:guid}/components")]
    public Task<IActionResult> AssignEmployeeSalaryComponent(Guid school, Guid employeeId, EmployeeSalaryComponentInput input, CancellationToken cancellation)
    {
        var sanitized = input with { EmployeeId = employeeId };
        return Execute(a => service.AssignEmployeeSalaryComponent(a, school, sanitized, cancellation), 201);
    }

    // 3. Payroll Runs
    [HttpGet("runs")]
    public Task<IActionResult> PayrollRuns(
        Guid school,
        [FromQuery] string? status,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetPayrollRuns(a, school, status, offset, limit, cancellation));

    [HttpGet("runs/{id:guid}")]
    public Task<IActionResult> PayrollRun(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.GetPayrollRun(a, school, id, cancellation));

    [HttpPost("runs")]
    public Task<IActionResult> CreatePayrollRun(Guid school, CreatePayrollRunInput input, CancellationToken cancellation) =>
        Execute(a => service.CreatePayrollRun(a, school, input, cancellation), 201);

    [HttpPost("runs/{id:guid}/calculate")]
    public Task<IActionResult> CalculatePayroll(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.CalculatePayroll(a, school, id, cancellation));

    [HttpPost("runs/{id:guid}/decision")]
    public Task<IActionResult> DecidePayroll(Guid school, Guid id, PayrollDecisionInput input, CancellationToken cancellation) =>
        Execute(a => input.Action.ToLowerInvariant() switch
        {
            "submit" or "submitted" => service.SubmitPayroll(a, school, id, cancellation),
            "approve" or "approved" => service.ApprovePayroll(a, school, id, cancellation),
            "pay" or "paid" => service.MarkPayrollPaid(a, school, id, cancellation),
            "cancel" or "cancelled" => service.CancelPayroll(a, school, id, cancellation),
            _ => throw new OperationProblem(400, "الإجراء المطلوب غير صالح (submit / approve / pay / cancel).")
        });

    // 4. Self-Service Payslips
    [HttpGet("my-employment")]
    public Task<IActionResult> MyEmployment(Guid school,CancellationToken cancellation) => Execute(a=>service.GetMyEmployment(a,school,cancellation));

    [HttpGet("my-payslips")]
    public Task<IActionResult> MyPayslips(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetMyPayslips(a, school, cancellation));
}
