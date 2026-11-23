using awn_mvc.Authentication;
using awn_mvc.Communication;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/communication/{school:guid}"), Authorize, AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class CommunicationController(CommunicationService service, ILogger<CommunicationController> logger) : ControllerBase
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
        catch (SqlException e) when (e.Number == 52003)
        {
            return Conflict(new { success = false, message = "يوجد تعارض في مواعيد الساعات المكتبية لهذا الموظف." });
        }
        catch (SqlException e) when (e.Number == 52004)
        {
            return Conflict(new { success = false, message = "لا توجد علاقة نشطة بين ولي الأمر والطالب المحدد." });
        }
        catch (SqlException e) when (e.Number is >= 53000 and <= 53099)
        {
            return Conflict(new { success = false, message = e.Message });
        }
        catch (SqlException e) when (e.Number is 1205 or 2601 or 2627 or 547 || e.Number is >= 51000 and <= 52999)
        {
            logger.LogWarning(e, "Communication conflict");
            return Conflict(new { success = false, message = "تعارض مع تعديل متزامن أو حجز قائم. حدّث البيانات وأعد المحاولة." });
        }
        catch (SqlException e)
        {
            logger.LogError(e, "Communication operation failed");
            return StatusCode(503, new { success = false, message = "تعذر إكمال العملية في خدمة التواصل. حاول لاحقاً." });
        }
    }

    [HttpGet("video-meetings")]
    public Task<IActionResult> VideoMeetings(Guid school,CancellationToken ct)=>Execute(a=>service.VideoMeetings(a,school,ct));
    [HttpPost("video-meetings")]
    public Task<IActionResult> RequestVideo(Guid school,VideoMeetingRequest x,CancellationToken ct)=>Execute(a=>service.RequestVideo(a,school,x,ct),201);
    [HttpPost("video-meetings/{id:guid}/decision")]
    public Task<IActionResult> DecideVideo(Guid school,Guid id,VideoMeetingDecision x,CancellationToken ct)=>Execute(a=>service.DecideVideo(a,school,id,x,ct));
    [HttpPost("video-meetings/{id:guid}/join")]
    public Task<IActionResult> JoinVideo(Guid school,Guid id,CancellationToken ct)=>Execute(a=>service.JoinVideo(a,school,id,ct));
    // 1. Circulars
    [HttpGet("circulars")]
    public Task<IActionResult> Circulars(
        Guid school,
        [FromQuery] string? status,
        [FromQuery] string? cursor,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetCirculars(a, school, status, cursor, offset, limit, cancellation));

    [HttpGet("circulars/audience-options")]
    public Task<IActionResult> CircularAudienceOptions(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetCircularAudienceOptions(a, school, cancellation));

    [HttpGet("circulars/{id:guid}")]
    public Task<IActionResult> Circular(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.GetCircular(a, school, id, cancellation));

    [HttpPost("circulars")]
    public Task<IActionResult> SaveCircular(Guid school, CircularInput input, CancellationToken cancellation) =>
        Execute(a => service.SaveCircular(a, school, input, cancellation), 201);

    [HttpPost("circulars/{id:guid}/publish")]
    public Task<IActionResult> PublishCircular(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.PublishCircular(a, school, id, cancellation));

    [HttpPost("circulars/{id:guid}/acknowledge")]
    public Task<IActionResult> AcknowledgeCircular(Guid school, Guid id, CancellationToken cancellation) =>
        Execute(a => service.AcknowledgeCircular(a, school, id, cancellation));

    // 2. Office Hours & Appointments
    [HttpGet("slots")]
    public Task<IActionResult> Slots(
        Guid school,
        [FromQuery] Guid? employeeId,
        [FromQuery] DateOnly? fromDate,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetSlots(a, school, employeeId, fromDate, cancellation));

    [HttpPost("slots")]
    public Task<IActionResult> CreateSlot(Guid school, SlotInput input, CancellationToken cancellation) =>
        Execute(a => service.CreateSlot(a, school, input, cancellation), 201);

    [HttpGet("appointments")] public Task<IActionResult> MeetingHistory(Guid school,CancellationToken cancellation) => Execute(a=>service.MeetingHistory(a,school,cancellation));

    [HttpPost("appointments")]
    public Task<IActionResult> BookAppointment(Guid school, AppointmentInput input, CancellationToken cancellation) =>
        Execute(a => service.BookAppointment(a, school, input, cancellation), 201);

    [HttpPost("appointments/{id:guid}/decision")]
    public Task<IActionResult> DecideAppointment(Guid school, Guid id, AppointmentDecisionInput input, CancellationToken cancellation) =>
        Execute(a => service.DecideAppointment(a, school, id, input, cancellation));

    // 3. Conversations & Messages
    [HttpGet("recipients")]
    public Task<IActionResult> Recipients(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetRecipients(a, school, cancellation));

    [HttpGet("conversations")]
    public Task<IActionResult> Conversations(Guid school, CancellationToken cancellation) =>
        Execute(a => service.GetConversations(a, school, cancellation));

    [HttpPost("conversations")]
    public Task<IActionResult> CreateConversation(Guid school, ConversationInput input, CancellationToken cancellation) =>
        Execute(a => service.CreateConversation(a, school, input, cancellation), 201);

    [HttpGet("conversations/{id:guid}/messages")]
    public Task<IActionResult> Messages(
        Guid school,
        Guid id,
        [FromQuery] string? cursor,
        [FromQuery] int offset = 0,
        [FromQuery] int limit = 50,
        CancellationToken cancellation = default) =>
        Execute(a => service.GetMessages(a, school, id, cursor, offset, limit, cancellation));

    [HttpPost("conversations/{id:guid}/messages")]
    public Task<IActionResult> SendMessage(Guid school, Guid id, MessageInput input, CancellationToken cancellation) =>
        Execute(a => service.SendMessage(a, school, id, input, cancellation), 201);
}
