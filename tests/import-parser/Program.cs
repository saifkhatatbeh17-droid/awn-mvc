using awn_mvc.Integrations;

var checks = 0;
void Assert(bool value, string label)
{
    if (!value) throw new Exception(label);
    checks++;
    Console.WriteLine("PASS " + label);
}
void Reject(string payload, string label)
{
    try { ImportPayloadParser.Parse(payload); }
    catch (FormatException) { Assert(true, label); return; }
    throw new Exception("Accepted invalid import: " + label);
}
var csv = ImportPayloadParser.Parse("\uFEFFstudentNumber,givenName,familyName,notes\r\nS1,\"Ali, Ahmad\",Family,\"first line\r\nsecond \"\"quoted\"\" line\"\r\nS2,Sara,Family,ok");
Assert(csv.Count == 2, "Quoted line endings do not create extra students");
Assert(csv[0]["givenName"] == "Ali, Ahmad", "Quoted comma stays within the field");
Assert(csv[0]["notes"].Contains("second \"quoted\" line"), "Escaped quotation marks are preserved");
var json = ImportPayloadParser.Parse("[{\"studentNumber\":\"S1\",\"givenName\":\"علي\",\"email\":null}]");
Assert(json[0]["GIVENNAME"] == "علي" && json[0]["email"] == "", "Unicode and null JSON values are handled");
Reject("code,Code\nS1,S2", "Duplicate CSV headers are rejected");
Reject("code,name\nS1,Ali,extra", "Extra CSV columns are not silently discarded");
Reject("code,name\nS1", "Missing CSV columns are not silently filled");
Reject("code,name\nS1,\"unfinished", "Unclosed quoted CSV field is rejected");
Reject("[{\"code\":\"S1\"},42]", "Nonobject JSON rows are not silently omitted");
Reject("[{\"code\":\"S1\",\"CODE\":\"S2\"}]", "Case-insensitive duplicate JSON fields are rejected");
Reject("[{\"code\":{\"nested\":true}}]", "Nested JSON fields are rejected");
Reject("code\n" + string.Join("\n", Enumerable.Range(0, 501)), "Oversized row count is rejected");
Reject(new string('ع', ImportPayloadParser.MaximumBytes / 2 + 1), "Limit is measured in UTF8 bytes");
Console.WriteLine($"PASS {checks} import parser checks");
