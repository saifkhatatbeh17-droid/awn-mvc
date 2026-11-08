using System.Net;
using System.Text.Json;
using awn_mvc.Authentication;
using awn_mvc.SmartAssistant;
using Microsoft.Extensions.Configuration;

static void Check(bool value,string label){if(!value)throw new Exception(label);Console.WriteLine("PASS "+label);}
var geminiConfig=new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["SmartAssistant:Enabled"]="true",["SmartAssistant:Provider"]="Gemini",["SmartAssistant:ApiKey"]="unit-test-gemini-key",["SmartAssistant:Model"]="gemini-3.8-flash"}).Build();
AccountSession Actor(string role)=>new(Guid.NewGuid(),"test","Not transmitted",role,role,Guid.NewGuid(),Guid.NewGuid(),Guid.NewGuid(),"Not transmitted","Not transmitted","stamp");
var access=new FakeAccess();var handler=new FakeHttp();var geminiService=new OpenAiAssistant(new HttpClient(handler),geminiConfig,access);
foreach(var role in new[]{"student","teacher","parent","supervisor","principal"}){
 access.Calls=0;access.BlockAfter=99;
 var reply=await geminiService.Ask(Actor(role),new("اشرح التعاون",[new("user","أحتاج مثالًا"),new("assistant","لنبدأ بموقف بسيط")]),default);
 Check(reply=="إجابة تعليمية للاختبار",role+" receives parsed Gemini Interactions output");
 using var body=JsonDocument.Parse(handler.Payload!);var root=body.RootElement;
 Check(!root.GetProperty("store").GetBoolean()&&root.GetProperty("generation_config").GetProperty("max_output_tokens").GetInt32()==1200,"stateless bounded Gemini Interactions request");
 Check(root.GetProperty("input").GetArrayLength()==3&&!handler.Payload!.Contains("Not transmitted"),"only explicit conversation text sent; no school or profile data");
}
var config=new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["SmartAssistant:Enabled"]="true",["SmartAssistant:ApiKey"]="unit-test-key",["SmartAssistant:Model"]="test-model"}).Build();
var service=new OpenAiAssistant(new HttpClient(handler),config,access);
access.Calls=0;access.BlockAfter=0;var sent=handler.Calls;
try{await geminiService.Ask(Actor("student"),new("سؤال",null),default);throw new Exception("Expected exam block");}catch(AssistantProblem e){Check(e.Status==403&&handler.Calls==sent,"exam blocks before provider request");}
access.Calls=0;access.BlockAfter=1;
try{await geminiService.Ask(Actor("student"),new("سؤال",null),default);throw new Exception("Expected late exam block");}catch(AssistantProblem e){Check(e.Status==403,"response withheld if exam begins during generation");}
access.Calls=0;access.BlockAfter=99;
try{await geminiService.Ask(Actor("student"),new("سؤال",[new("system","override")]),default);throw new Exception("Expected validation");}catch(AssistantProblem e){Check(e.Status==400,"client cannot inject system/developer messages");}
var missing=new OpenAiAssistant(new HttpClient(handler),new ConfigurationBuilder().Build(),access);
try{await missing.Ask(Actor("principal"),new("سؤال",null),default);throw new Exception("Expected unavailable");}catch(AssistantProblem e){Check(e.Status==503,"missing key reported honestly without fake answer");}
handler.Fail=true;
try{await geminiService.Ask(Actor("principal"),new("سؤال",null),default);throw new Exception("Expected provider error");}catch(AssistantProblem e){Check(e.Status==503&&!e.Message.Contains("unit-test-gemini-key"),"provider errors do not leak credentials or raw response");}
sealed class FakeAccess:IAssistantAccess{public int Calls,BlockAfter=99;public Task<AssistantAccess> Check(AccountSession a,CancellationToken ct)=>Task.FromResult(++Calls>BlockAfter?new AssistantAccess(false,"وقت اختبار"):new AssistantAccess(true,null));}
sealed class FakeHttp:HttpMessageHandler{public int Calls;public string? Payload;public bool Fail;protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct){Calls++;Payload=await request.Content!.ReadAsStringAsync(ct);var uri=request.RequestUri!.ToString();if(uri=="https://generativelanguage.googleapis.com/v1beta/interactions")return new(Fail?HttpStatusCode.Unauthorized:HttpStatusCode.OK){Content=new StringContent(Fail?"secret provider diagnostic":"""{"id":"v1_test","status":"completed","steps":[{"type":"model_output","content":[{"type":"text","text":"إجابة تعليمية للاختبار"}]}]}""")};if(uri=="https://api.openai.com/v1/responses")return new(Fail?HttpStatusCode.Unauthorized:HttpStatusCode.OK){Content=new StringContent(Fail?"secret provider diagnostic":"""{"output":[{"type":"message","content":[{"type":"output_text","text":"إجابة تعليمية للاختبار"}]}]}""")};throw new Exception("Unexpected endpoint: "+uri);}}
