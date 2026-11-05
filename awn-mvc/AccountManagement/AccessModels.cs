using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
namespace awn_mvc.AccountManagement;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)] public sealed record AccessGrantInput(Guid UserId, [Required] string Role, [Required, StringLength(500)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)] public sealed record AccessRevokeInput([Required, StringLength(500)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)] public sealed record AccountBasicsInput([Required, StringLength(100)] string Name, [Required, StringLength(50)] string Username, [Required] string Revision, [Required, StringLength(500)] string Note);
