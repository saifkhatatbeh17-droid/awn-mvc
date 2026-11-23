using System.Collections.Concurrent;

namespace awn_mvc.Authentication;

/// <summary>
/// Counts failed sign-ins per client address (H1). A whole school signs in from one public address,
/// so successful sign-ins are never counted here; only failures are, which is what password spraying
/// produces. Guessing one account is still stopped by the account lockout (5 failures, 15 minutes).
/// </summary>
public sealed class LoginFailureThrottle(TimeProvider clock)
{
    public const int FailureLimit = 30;
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(5);
    const int SweepAbove = 10_000;

    readonly ConcurrentDictionary<string, Bucket> buckets = new();

    sealed class Bucket
    {
        public int Count;
        public DateTimeOffset Started;
    }

    public bool IsBlocked(string client)
    {
        if (!buckets.TryGetValue(client, out var bucket)) return false;
        lock (bucket)
        {
            if (clock.GetUtcNow() - bucket.Started >= Window) return false;
            return bucket.Count >= FailureLimit;
        }
    }

    public void RecordFailure(string client)
    {
        var now = clock.GetUtcNow();
        var bucket = buckets.GetOrAdd(client, _ => new Bucket { Started = now });
        lock (bucket)
        {
            if (now - bucket.Started >= Window)
            {
                bucket.Started = now;
                bucket.Count = 0;
            }
            bucket.Count++;
        }
        if (buckets.Count > SweepAbove)
            foreach (var (key, old) in buckets)
                if (now - old.Started >= Window)
                    buckets.TryRemove(key, out _);
    }
}
