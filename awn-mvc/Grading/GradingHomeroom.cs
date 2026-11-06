using System.Data;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Grading;
public sealed partial class GradingService
{
 private static async Task<Dictionary<string,object?>?> HomeroomApproval(SqlConnection c,SqlTransaction? t,Guid school,Guid book,CancellationToken ct)
 {
  var rows=await Rows(c,t,"SELECT r.ReviewedByUserId AS userId,r.ReviewedAtUtc AS at,r.SubmissionRevision AS revision,CONCAT(p.GivenName,N' ',p.FamilyName) AS name FROM assessment.HomeroomGradeReview r JOIN assessment.Gradebook b ON b.SchoolId=r.SchoolId AND b.GradebookId=r.GradebookId JOIN academic.TeachingAssignment ta ON ta.SchoolId=b.SchoolId AND ta.TeachingAssignmentId=b.TeachingAssignmentId JOIN academic.HomeroomAssignment h ON h.HomeroomAssignmentId=r.HomeroomAssignmentId AND h.SchoolId=b.SchoolId AND h.ClassSectionId=ta.ClassSectionId AND h.SchoolYearId=ta.SchoolYearId JOIN people.EmployeeProfile e ON e.EmployeeId=h.EmployeeId JOIN security.UserAccount u ON u.UserId=r.ReviewedByUserId AND u.PersonId=e.PersonId JOIN people.Person p ON p.PersonId=u.PersonId WHERE b.SchoolId=@s AND b.GradebookId=@id AND h.Status='active' AND e.EmploymentStatus IN('active','on_leave') AND r.SubmissionRevision=b.Revision-CASE b.Status WHEN 'reviewed' THEN 1 WHEN 'approved' THEN 2 WHEN 'locked' THEN 3 ELSE 0 END;",ct,("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,book));
  return rows.Count==1?rows[0]:null;
 }
 private static async Task RequireHomeroom(SqlConnection c,SqlTransaction t,AccountSession a,Guid school,Guid id,string command,CancellationToken ct)
 {
  if(command is not ("reviewed" or "approved" or "publish"))return;
  var approval=await HomeroomApproval(c,t,school,id,ct);
  if(approval is null)throw new OperationProblem(409,"يجب أن يعتمد مربي الصف النسخة الحالية أولًا من سجل طلاب شعبته، قبل المشرف والمدير.");
  if((Guid)approval["userId"]! == a.Id)throw new OperationProblem(403,"اعتماد المشرف والمدير يجب أن يكون مستقلًا عن مربي الصف الذي دقق الكشف.");
  if(command is "approved" or "publish")
  {
   var reviews=await Rows(c,t,"SELECT ActorUserId AS actor FROM assessment.GradebookWorkflowEvent WHERE SchoolId=@s AND GradebookId=@id AND ToStatus='reviewed' AND Revision=@v;",ct,("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,id),("@v",SqlDbType.Int,(int)approval["revision"]!+1));
   if(reviews.Count!=1)throw new OperationProblem(409,"يلزم اعتماد المشرف للنسخة الحالية بعد مربي الصف.");
   if((Guid)reviews[0]["actor"]! == a.Id||(Guid)reviews[0]["actor"]! == (Guid)approval["userId"]!)throw new OperationProblem(403,"تتطلب مراحل مربي الصف والمشرف والمدير ثلاثة أشخاص مستقلين.");
  }
 }
}
