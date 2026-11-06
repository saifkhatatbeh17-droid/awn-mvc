using System.Data;
using Microsoft.Data.SqlClient;
namespace awn_mvc.Timetables;

public static class WorkloadRules
{
 public static async Task<string?> Check(SqlConnection c,SqlTransaction t,Guid school,Guid employee,Guid term,Guid subject,Guid section,Guid assignment,int weekly,CancellationToken ct)
 {
  async Task<int?> Scalar(string sql){await using var q=new SqlCommand(sql,c,t);q.Parameters.AddWithValue("@s",school);q.Parameters.AddWithValue("@e",employee);q.Parameters.AddWithValue("@t",term);q.Parameters.AddWithValue("@su",subject);q.Parameters.AddWithValue("@cl",section);q.Parameters.AddWithValue("@id",assignment);var n=await q.ExecuteScalarAsync(ct);return n is null or DBNull?null:Convert.ToInt32(n);}
  var capacity=await Scalar("SELECT BasePeriods-ReductionPeriods FROM academic.TeacherWeeklyCapacity WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND TermId=@t AND EmployeeId=@e AND SubjectId=@su;");
  if(capacity is null)return "هيئ مادة المعلم وطاقته الأسبوعية للفصل أولًا من إعدادات الأنصبة.";
  var used=await Scalar("SELECT COALESCE(SUM(WeeklyPeriods),0) FROM academic.TeachingAssignment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND EmployeeId=@e AND TermId=@t AND Status='active' AND TeachingAssignmentId<>@id;")??0;
  if(used+weekly>capacity)return "يتجاوز الإسناد طاقة المعلم الأسبوعية بعد التخفيضات.";
  var demand=await Scalar("SELECT r.WeeklyPeriods FROM academic.SubjectWeeklyRequirement r WITH(UPDLOCK,HOLDLOCK) JOIN academic.ClassSection cl ON cl.SchoolId=r.SchoolId AND cl.GradeLevelId=r.GradeLevelId JOIN core.AcademicTerm term ON term.SchoolId=cl.SchoolId AND term.SchoolYearId=cl.SchoolYearId AND term.TermId=r.TermId WHERE r.SchoolId=@s AND r.TermId=@t AND r.SubjectId=@su AND cl.ClassSectionId=@cl;");
  if(demand is null)return "حدد حصص هذه المادة للصف في الخطة الأسبوعية أولًا.";
  var assigned=await Scalar("SELECT COALESCE(SUM(WeeklyPeriods),0) FROM academic.TeachingAssignment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND TermId=@t AND SubjectId=@su AND ClassSectionId=@cl AND Status='active' AND TeachingAssignmentId<>@id;")??0;
  return assigned+weekly>demand?"مجموع الحصص المسندة للمادة في هذه الشعبة يتجاوز احتياجها المعتمد.":null;
 }
}
