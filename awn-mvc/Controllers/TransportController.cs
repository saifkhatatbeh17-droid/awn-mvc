using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using awn_mvc.Transport;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/transport/{school:guid}"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class TransportController(TransportService service, ILogger<TransportController> logger) : ControllerBase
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
        catch (SqlException e) when (e.Number == 53300)
        {
            return Conflict(new { success = false, message = "لا يمكن إسناد مركبة منسقة أو ملغاة إلى الرحلة." });
        }
        catch (SqlException e) when (e.Number == 53301)
        {
            return Conflict(new { success = false, message = "السائق المخصص غير موجود أو غير نشط في المدرسة." });
        }
        catch (SqlException e) when (e.Number == 53302)
        {
            return Conflict(new { success = false, message = "الرحلة المكتملة يجب أن تحتوي على وقت البدء ووقت الانتهاء." });
        }
        catch (SqlException e) when (e.Number == 52102)
        {
            return Conflict(new { success = false, message = "الطالب غير مسجل في مسار هذه الرحلة أو خارج فترة الاشتراك النشطة." });
        }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and <= 52999)
        {
            logger.LogWarning(e, "Transport conflict");
            return Conflict(new { success = false, message = "تعارض مع تعديل متزامن أو قيد قائم. حدّث البيانات وأعد المحاولة." });
        }
        catch (SqlException e)
        {
            logger.LogError(e, "Transport operation failed");
            return StatusCode(503, new { success = false, message = "تعذر إكمال العملية في خدمة النقل المدرسي. حاول لاحقاً." });
        }
    }

    // 0. Options / Lookups
    [HttpGet("options")]
    public Task<IActionResult> Options(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetOptions(a, school, cancellation));

    // 1. Vehicles
    [HttpGet("vehicles")]
    public Task<IActionResult> Vehicles(
        Guid school,
        [FromQuery] string? status,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetVehicles(a, school, status, offset, limit, cancellation));

    [HttpPost("vehicles")]
    public Task<IActionResult> SaveVehicle(Guid school, VehicleInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveVehicle(a, school, input, cancellation));

    // 2. Routes & Stops
    [HttpGet("routes")]
    public Task<IActionResult> Routes(
        Guid school,
        [FromQuery] string? status,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetRoutes(a, school, status, cancellation));

    [HttpGet("routes/{id:guid}")]
    public Task<IActionResult> Route(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.GetRoute(a, school, id, cancellation));

    [HttpPost("routes")]
    public Task<IActionResult> SaveRoute(Guid school, RouteInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveRoute(a, school, input, cancellation));

    [HttpPost("routes/{id:guid}/stops")]
    public Task<IActionResult> SaveRouteStops(Guid school, Guid id, List<RouteStopInput> stops, CancellationToken cancellation) =>
        Execute(a => service.SaveRouteStops(a, school, id, stops, cancellation));

    // 3. Route Runs
    [HttpGet("runs")]
    public Task<IActionResult> Runs(
        Guid school,
        [FromQuery] DateOnly? date,
        [FromQuery] Guid? routeId,
        [FromQuery] string? direction,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetRuns(a, school, date, routeId, direction, cancellation));

    [HttpPost("runs")]
    public Task<IActionResult> CreateRun(Guid school, CreateRunInput input, CancellationToken cancellation) =>
        Execute(a => service.CreateRun(a, school, input, cancellation), 201);

    [HttpPost("runs/{id:guid}/status")]
    public Task<IActionResult> UpdateRunStatus(Guid school, Guid id, UpdateRunStatusInput input, CancellationToken cancellation) =>
        Execute(a => service.UpdateRunStatus(a, school, id, input, cancellation));

    // 4. Student Rides
    [HttpGet("runs/{id:guid}/rides")]
    public Task<IActionResult> RunRides(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.GetRunRides(a, school, id, cancellation));

    [HttpPost("runs/{id:guid}/rides/board")]
    public Task<IActionResult> RecordStudentBoarding(Guid school, Guid id, StudentRideActionInput input, CancellationToken cancellation) =>
        Execute(a => service.RecordStudentBoarding(a, school, id, input.TransportEnrollmentId, cancellation));

    [HttpPost("runs/{id:guid}/rides/alight")]
    public Task<IActionResult> RecordStudentAlighting(Guid school, Guid id, StudentRideActionInput input, CancellationToken cancellation) =>
        Execute(a => service.RecordStudentAlighting(a, school, id, input.TransportEnrollmentId, cancellation));

    // 5. Transport Enrollments
    [HttpGet("enrollments")]
    public Task<IActionResult> Enrollments(
        Guid school,
        [FromQuery] Guid? routeId,
        [FromQuery] string? status,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetEnrollments(a, school, routeId, status, cancellation));

    [HttpPost("enrollments")]
    public Task<IActionResult> SaveEnrollment(Guid school, TransportEnrollmentInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveEnrollment(a, school, input, cancellation));
    // 6. Ride notices ("won't ride today")
    [HttpGet("family")]
    public Task<IActionResult> FamilyTransport(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetFamilyTransport(a, school, cancellation));

    [HttpPost("family/notices")]
    public Task<IActionResult> SaveRideNotice(Guid school, RideNoticeInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveRideNotice(a, school, input, cancellation), 201);

    [HttpPost("family/notices/{id:guid}/cancel")]
    public Task<IActionResult> CancelRideNotice(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.CancelRideNotice(a, school, id, cancellation));

    [HttpGet("notices")]
    public Task<IActionResult> RideNotices(Guid school, [FromQuery] DateOnly? date, [FromQuery] int? days, CancellationToken cancellation) =>
        Execute(a => service.GetRideNotices(a, school, date, days, cancellation));
}
