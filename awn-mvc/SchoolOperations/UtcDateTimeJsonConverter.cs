using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
namespace awn_mvc.SchoolOperations;

/// <summary>
/// Every timestamp the database keeps is UTC (columns end in Utc); only learning.Assignment.DueAtLocal is local,
/// and it is sent as text. SqlClient returns those timestamps with an unspecified kind, which serialised
/// without a zone and made browsers read them as their own local time. A timestamp is therefore written as
/// UTC ("Z"). A value at exactly midnight with no zone is a calendar date (a date column) and stays as it was.
/// </summary>
public sealed class UtcDateTimeJsonConverter : JsonConverter<DateTime>
{
    public override DateTime Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
        reader.GetDateTime();

    public override void Write(Utf8JsonWriter writer, DateTime value, JsonSerializerOptions options)
    {
        if (value.Kind == DateTimeKind.Unspecified && value.TimeOfDay == TimeSpan.Zero)
            writer.WriteStringValue(value.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture));
        else
            writer.WriteStringValue(value.Kind == DateTimeKind.Local ? value.ToUniversalTime() : DateTime.SpecifyKind(value, DateTimeKind.Utc));
    }
}
