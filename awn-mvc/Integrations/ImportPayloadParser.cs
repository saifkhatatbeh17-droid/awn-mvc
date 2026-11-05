using System.Text;
using System.Text.Json;
using Microsoft.VisualBasic.FileIO;

namespace awn_mvc.Integrations;

internal static class ImportPayloadParser
{
    internal const int MaximumBytes = 2 * 1024 * 1024;
    internal const int MaximumRows = 500;

    internal static List<Dictionary<string, string>> Parse(string content)
    {
        if (string.IsNullOrWhiteSpace(content))
            throw new FormatException("محتوى ملف الاستيراد فارغ.");
        if (Encoding.UTF8.GetByteCount(content) > MaximumBytes)
            throw new FormatException("الحد الأقصى لملف الاستيراد 2 ميغابايت.");
        var input = content.Trim().TrimStart('\uFEFF');
        return input.StartsWith('[') ? ParseJson(input) : ParseCsv(input);
    }

    private static List<Dictionary<string, string>> ParseJson(string content)
    {
        try
        {
            using var document = JsonDocument.Parse(content, new JsonDocumentOptions { MaxDepth = 8 });
            var rows = new List<Dictionary<string, string>>();
            foreach (var element in document.RootElement.EnumerateArray())
            {
                if (element.ValueKind != JsonValueKind.Object)
                    throw new FormatException("كل صف في JSON يجب أن يكون سجلًا من الحقول؛ لا تُهمل الصفوف غير الصالحة.");
                var row = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (var property in element.EnumerateObject())
                {
                    var name = property.Name.Trim();
                    if (name.Length is 0 or > 80 || row.ContainsKey(name))
                        throw new FormatException("أسماء الحقول يجب أن تكون واضحة وغير مكررة.");
                    if (property.Value.ValueKind is JsonValueKind.Object or JsonValueKind.Array)
                        throw new FormatException("قيم حقول الاستيراد يجب أن تكون بسيطة؛ القوائم والسجلات المتداخلة غير مدعومة.");
                    row.Add(name, property.Value.ValueKind == JsonValueKind.Null ? "" : property.Value.ToString().Trim());
                }
                if (row.Count > 50)
                    throw new FormatException("الحد الأقصى 50 حقلًا في السجل.");
                rows.Add(row);
                LimitRows(rows.Count);
            }
            return rows;
        }
        catch (JsonException)
        {
            throw new FormatException("صيغة JSON في ملف الاستيراد غير صالحة.");
        }
    }

    private static List<Dictionary<string, string>> ParseCsv(string content)
    {
        using var parser = new TextFieldParser(new StringReader(content))
        {
            TextFieldType = FieldType.Delimited,
            HasFieldsEnclosedInQuotes = true,
            TrimWhiteSpace = true
        };
        parser.SetDelimiters(",");
        try
        {
            var headers = parser.ReadFields() ?? [];
            if (headers.Length is 0 or > 50 || headers.Any(h => h.Length is 0 or > 80) ||
                headers.Distinct(StringComparer.OrdinalIgnoreCase).Count() != headers.Length)
                throw new FormatException("ترويسة CSV يجب أن تحتوي حقولًا واضحة وغير مكررة، بحد أقصى 50 حقلًا.");
            var rows = new List<Dictionary<string, string>>();
            while (!parser.EndOfData)
            {
                var fields = parser.ReadFields() ?? [];
                if (fields.Length != headers.Length)
                    throw new FormatException($"عدد حقول سجل CSV رقم {rows.Count + 1} لا يطابق الترويسة.");
                var row = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                for (var i = 0; i < headers.Length; i++)
                    row.Add(headers[i], fields[i]);
                rows.Add(row);
                LimitRows(rows.Count);
            }
            if (rows.Count == 0)
                throw new FormatException("ملف CSV يجب أن يحتوي ترويسة وسجل بيانات واحدًا على الأقل.");
            return rows;
        }
        catch (MalformedLineException)
        {
            throw new FormatException($"صيغة CSV غير صالحة قرب السطر {parser.ErrorLineNumber}؛ تحقق من علامات الاقتباس.");
        }
    }

    private static void LimitRows(int count)
    {
        if (count > MaximumRows)
            throw new FormatException("الحد الأقصى لصفوف الدفعة الواحدة 500 صف.");
    }
}
