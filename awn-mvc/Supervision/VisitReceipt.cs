using System.Data;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Supervision;
public sealed partial class SupervisionService
{
 public async Task<object> ReadVisit(AccountSession a,Guid? requested,Guid id,CancellationToken ct){
  if(a.Role!="teacher")throw new OperationProblem(403,"تأكيد الاطلاع للمعلم صاحب التقييم فقط.");
  var school=School(a,requested);await using var c=accounts.Connect();await c.OpenAsync(ct);var scope=await Scope(c,null,a,school,"supervision.read",ct);var visit=await Find(c,null,a,school,id,scope.Today,ct);
  if((string)visit["status"]! !="completed")throw new OperationProblem(409,"لم يُستكمل التقييم بعد.");
  await using var cmd=Command(c,null,"INSERT learning.TeacherVisitReceipt(SchoolId,SupervisoryVisitId,UserId) SELECT @s,@id,@u WHERE NOT EXISTS(SELECT 1 FROM learning.TeacherVisitReceipt WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND SupervisoryVisitId=@id AND UserId=@u);",("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,id),("@u",SqlDbType.UniqueIdentifier,a.Id));await cmd.ExecuteNonQueryAsync(ct);return new{id};
 }
}
