using awn_mvc.Authentication;
namespace awn_mvc.SmartAssistant;
public sealed record AssistantAccess(bool Allowed, string? Reason, DateTime? NextExamAt = null);
public interface IAssistantAccess
{
    Task<AssistantAccess> Check(AccountSession actor, CancellationToken ct);
}
