using System.Data;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace awn_mvc.SchoolOperations;

/// <summary>One sort key of a keyset page. The expression must be NOT NULL and the last key must be unique.</summary>
public sealed record KeyColumn(string Expression, SqlDbType Type, bool Descending);

/// <summary>
/// Keyset (cursor) paging over a deterministic ORDER BY.
/// The cursor holds only the position (the sort keys of the last row returned) and a hash of the scope
/// (endpoint, school and filters), so the caller's filters and permissions are always re-applied and a cursor
/// cannot be replayed against another list. Keys are read from the database row, never from the JSON payload,
/// so datetime2 values keep their full 100ns precision.
/// </summary>
public sealed class Keyset
{
    const int MaxCursorLength = 512;
    readonly KeyColumn[] keys;
    readonly string scopeHash;
    readonly object?[]? after;

    public int Limit { get; }
    public bool HasCursor => after is not null;

    Keyset(string scope, KeyColumn[] keys, int limit, object?[]? after)
    {
        this.keys = keys;
        scopeHash = Hash(scope);
        Limit = limit;
        this.after = after;
    }

    /// <param name="scope">Everything that defines the list: endpoint, school, parent id, filters.</param>
    public static Keyset Parse(string scope, string? cursor, int offset, int limit, params KeyColumn[] keys)
    {
        if (keys.Length == 0)
            throw new ArgumentException("A keyset needs at least one key.", nameof(keys));
        if (limit is < 1 or > 200)
            throw new OperationProblem(400, "حدود عرض السجلات غير صالحة.");
        if (cursor is null)
        {
            if (offset < 0)
                throw new OperationProblem(400, "حدود عرض السجلات غير صالحة.");
            return new Keyset(scope, keys, limit, null);
        }
        if (offset != 0)
            throw new OperationProblem(400, "لا يُجمع بين المؤشر والإزاحة في الطلب نفسه.");
        return new Keyset(scope, keys, limit, Decode(scope, cursor, keys));
    }

    /// <summary>Hidden key columns to append to the SELECT list.</summary>
    public string Select => string.Concat(keys.Select((k, i) => $", {k.Expression} AS __k{i}"));

    /// <summary>The ORDER BY clause (without trailing semicolon).</summary>
    public string OrderBy => " ORDER BY " + string.Join(", ", keys.Select(k => k.Expression + (k.Descending ? " DESC" : " ASC"))) + " ";

    /// <summary>" AND (...)" positioned strictly after the cursor row, or empty for the first page.</summary>
    public string Where
    {
        get
        {
            if (after is null) return " ";
            string Op(int i) => keys[i].Descending ? "<" : ">";
            var expr = $"{keys[^1].Expression} {Op(keys.Length - 1)} @__c{keys.Length - 1}";
            for (var i = keys.Length - 2; i >= 0; i--)
                expr = $"{keys[i].Expression} {Op(i)} @__c{i} OR ({keys[i].Expression} = @__c{i} AND ({expr}))";
            // The leading range lets SQL Server seek on the first key before applying the tie-breakers.
            var lead = keys.Length > 1 ? $"{keys[0].Expression} {Op(0)}= @__c0 AND " : "";
            return $" AND ({lead}({expr})) ";
        }
    }

    /// <summary>Rows to fetch: one extra row tells whether a next page exists without a COUNT.</summary>
    public int Fetch => Limit + 1;

    public IEnumerable<(string, SqlDbType, object?)> Parameters
    {
        get
        {
            if (after is null) yield break;
            for (var i = 0; i < keys.Length; i++)
                yield return ($"@__c{i}", keys[i].Type, after[i]);
        }
    }

    /// <summary>Trims the extra row, strips the hidden key columns and returns the cursor of the next page.</summary>
    public (List<Dictionary<string, object?>> Records, string? NextCursor) Page(List<Dictionary<string, object?>> rows)
    {
        string? next = null;
        if (rows.Count > Limit)
        {
            rows.RemoveRange(Limit, rows.Count - Limit);
            next = Encode(rows[^1]);
        }
        foreach (var row in rows)
            for (var i = 0; i < keys.Length; i++)
                row.Remove($"__k{i}");
        return (rows, next);
    }

    string Encode(Dictionary<string, object?> row)
    {
        var values = new string[keys.Length];
        for (var i = 0; i < keys.Length; i++)
        {
            var v = row[$"__k{i}"] ?? throw new InvalidOperationException($"Keyset key {keys[i].Expression} returned NULL.");
            values[i] = keys[i].Type switch
            {
                SqlDbType.DateTime2 or SqlDbType.DateTime => ((DateTime)v).Ticks.ToString(CultureInfo.InvariantCulture),
                SqlDbType.Date => (v is DateOnly d ? d : DateOnly.FromDateTime((DateTime)v)).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                SqlDbType.UniqueIdentifier => ((Guid)v).ToString("N"),
                SqlDbType.Int or SqlDbType.BigInt or SqlDbType.SmallInt or SqlDbType.TinyInt => Convert.ToInt64(v, CultureInfo.InvariantCulture).ToString(CultureInfo.InvariantCulture),
                _ => Convert.ToString(v, CultureInfo.InvariantCulture)!
            };
        }
        var json = JsonSerializer.SerializeToUtf8Bytes(new CursorBody(scopeHash, values));
        return Convert.ToBase64String(json).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }

    static object?[] Decode(string scope, string cursor, KeyColumn[] keys)
    {
        var invalid = new OperationProblem(400, "مؤشر الصفحة غير صالح لهذه القائمة. أعد تحميلها من البداية.");
        if (cursor.Length is 0 or > MaxCursorLength) throw invalid;
        CursorBody? body;
        try
        {
            var b64 = cursor.Replace('-', '+').Replace('_', '/');
            b64 = b64.PadRight(b64.Length + (4 - b64.Length % 4) % 4, '=');
            body = JsonSerializer.Deserialize<CursorBody>(Convert.FromBase64String(b64));
        }
        catch (Exception e) when (e is FormatException or JsonException) { throw invalid; }
        if (body?.S != Hash(scope) || body.K is null || body.K.Length != keys.Length) throw invalid;
        var values = new object?[keys.Length];
        for (var i = 0; i < keys.Length; i++)
        {
            var s = body.K[i];
            var ok = true;
            switch (keys[i].Type)
            {
                case SqlDbType.DateTime2 or SqlDbType.DateTime:
                    ok = long.TryParse(s, NumberStyles.None, CultureInfo.InvariantCulture, out var ticks) && ticks >= DateTime.MinValue.Ticks && ticks <= DateTime.MaxValue.Ticks;
                    values[i] = ok ? new DateTime(ticks, DateTimeKind.Unspecified) : null;
                    break;
                case SqlDbType.Date:
                    ok = DateOnly.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date);
                    values[i] = ok ? date.ToDateTime(TimeOnly.MinValue) : null;
                    break;
                case SqlDbType.UniqueIdentifier:
                    ok = Guid.TryParseExact(s, "N", out var g);
                    values[i] = g;
                    break;
                case SqlDbType.Int or SqlDbType.BigInt or SqlDbType.SmallInt or SqlDbType.TinyInt:
                    ok = long.TryParse(s, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var n);
                    values[i] = n;
                    break;
                default:
                    ok = s is not null && s.Length <= 400;
                    values[i] = s;
                    break;
            }
            if (!ok) throw invalid;
        }
        return values;
    }

    static string Hash(string scope) =>
        Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes("awn.keyset.v1|" + scope)), 0, 12);

    sealed record CursorBody(string S, string[] K);
}
