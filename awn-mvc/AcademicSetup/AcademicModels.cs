using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;

namespace awn_mvc.AcademicSetup;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AcademicInput(
    [Required, StringLength(40)] string Code, [Required, StringLength(160)] string Name, [Required] string Status,
    DateOnly? StartDate, DateOnly? EndDate, Guid? YearId, Guid? StageId, Guid? GradeId,
    int? SortOrder, int? SequenceNo, int? Capacity, string? Revision);

public sealed class AcademicProblem(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}
public sealed record AcademicField(string Key, string Column, SqlDbType Type);
public sealed record AcademicDefinition(string Key, string Table, string Id, int CodeLength, int NameLength, string[] Statuses, AcademicField[] Fields);
public static class AcademicDefinitions
{
    private static AcademicField F(string key, string column, SqlDbType type) => new(key, column, type);
    private static readonly AcademicDefinition[] All = [
        new("years","core.SchoolYear","SchoolYearId",20,100,["planned","active","closed","archived"],[F("startDate","StartDate",SqlDbType.Date),F("endDate","EndDate",SqlDbType.Date)]),
        new("terms","core.AcademicTerm","TermId",30,100,["planned","active","closed","archived"],[F("yearId","SchoolYearId",SqlDbType.UniqueIdentifier),F("sequenceNo","SequenceNo",SqlDbType.SmallInt),F("startDate","StartDate",SqlDbType.Date),F("endDate","EndDate",SqlDbType.Date)]),
        new("stages","academic.Stage","StageId",40,120,["active","inactive","archived"],[F("sortOrder","SortOrder",SqlDbType.SmallInt)]),
        new("grades","academic.GradeLevel","GradeLevelId",40,120,["active","inactive","archived"],[F("stageId","StageId",SqlDbType.UniqueIdentifier),F("sortOrder","SortOrder",SqlDbType.SmallInt)]),
        new("classes","academic.ClassSection","ClassSectionId",40,120,["active","inactive","closed","archived"],[F("yearId","SchoolYearId",SqlDbType.UniqueIdentifier),F("gradeId","GradeLevelId",SqlDbType.UniqueIdentifier),F("capacity","Capacity",SqlDbType.SmallInt)]),
        new("subjects","academic.Subject","SubjectId",40,160,["active","inactive","archived"],[F("stageId","StageId",SqlDbType.UniqueIdentifier)])
    ];
    public static AcademicDefinition Get(string key) => All.FirstOrDefault(d => d.Key == key) ?? throw new AcademicProblem(404, "القسم الأكاديمي غير موجود.");
}
