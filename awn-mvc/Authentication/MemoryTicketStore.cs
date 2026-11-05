using System.Collections.Concurrent;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Extensions.Caching.Memory;
using System.Security.Cryptography;

namespace awn_mvc.Authentication;

// Single-instance local deployment. Restart revokes every ticket; use shared storage before scaling out.
public sealed class MemoryTicketStore(IMemoryCache cache) : ITicketStore
{
    private readonly ConcurrentDictionary<string, (Guid UserId, Guid Generation)> owners = new();
    public void RevokeUser(Guid userId)
    {
        foreach (var item in owners)
            if (item.Value.UserId == userId)
            {
                owners.TryRemove(item.Key, out _);
                cache.Remove(item.Key);
            }
    }
    public async Task<string> StoreAsync(AuthenticationTicket ticket)
    {
        var key = "awn-session:" + Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        await RenewAsync(key, ticket);
        return key;
    }
    public Task RenewAsync(string key, AuthenticationTicket ticket)
    {
        var generation = Guid.NewGuid();
        Guid.TryParse(ticket.Principal.FindFirstValue(ClaimTypes.NameIdentifier), out var userId);
        var registration = (UserId: userId, Generation: generation);
        owners[key] = registration;
        var options = new MemoryCacheEntryOptions { AbsoluteExpiration = ticket.Properties.ExpiresUtc ?? DateTimeOffset.UtcNow.AddMinutes(30) };
        options.RegisterPostEvictionCallback((evicted, _, reason, _) => { if (reason != EvictionReason.Replaced) ((ICollection<KeyValuePair<string, (Guid UserId, Guid Generation)>>)owners).Remove(new((string)evicted, registration)); });
        cache.Set(key, TicketSerializer.Default.Serialize(ticket), options);
        return Task.CompletedTask;
    }
    public Task<AuthenticationTicket?> RetrieveAsync(string key) => Task.FromResult(cache.TryGetValue<byte[]>(key, out var bytes) && bytes is not null ? TicketSerializer.Default.Deserialize(bytes) : null);
    public Task RemoveAsync(string key)
    {
        owners.TryRemove(key, out _);
        cache.Remove(key);
        return Task.CompletedTask;
    }
}
