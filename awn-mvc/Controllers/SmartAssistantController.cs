using awn_mvc.Authentication;
using awn_mvc.SmartAssistant;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;
using System.Text.Json;
namespace awn_mvc.Controllers;

[ApiController, Route("api/smart-assistant"), Authorize(Roles="student,principal,supervisor,parent,teacher"), AutoValidateAntiforgeryToken]
[ResponseCache(NoStore=true,Location=ResponseCacheLocation.None)]
public sealed class SmartAssistantController(IAssistantAccess access, OpenAiAssistant assistant) : ControllerBase
{
    private AccountSession Actor => (AccountSession)HttpContext.Items[typeof(AccountSession)]!;
    [HttpGet("status")]
    public async Task<IActionResult> Status(CancellationToken ct)
    {
        try
        {
            var state=await access.Check(Actor,ct);
            return Ok(new {success=true,data=new {allowed=state.Allowed,reason=state.Reason,configured=assistant.Configured,nextExamAt=state.NextExamAt,serverNow=DateTime.UtcNow}});
        }
        catch(SqlException) { return StatusCode(503,new {success=false,message="تعذر التحقق من إتاحة عونك."}); }
    }
    [HttpPost("messages"), EnableRateLimiting("smart-assistant"), RequestSizeLimit(32768)]
    public async Task<IActionResult> Ask(AssistantQuestion input,CancellationToken ct)
    {
        try { return Ok(new {success=true,data=new {answer=await assistant.Ask(Actor,input,ct)}}); }
        catch(AssistantProblem e) { return StatusCode(e.Status,new {success=false,message=e.Message}); }
        catch(SqlException) { return StatusCode(503,new {success=false,message="تعذر التحقق من إتاحة عونك."}); }
        catch(HttpRequestException) { return StatusCode(503,new {success=false,message="تعذر الاتصال بعونك. حاول لاحقًا."}); }
        catch(OperationCanceledException) when(!ct.IsCancellationRequested) { return StatusCode(504,new {success=false,message="تأخرت الإجابة. حاول مجددًا."}); }
        catch(JsonException) { return StatusCode(503,new {success=false,message="لم تكتمل الإجابة. حاول مجددًا."}); }
    }
}
