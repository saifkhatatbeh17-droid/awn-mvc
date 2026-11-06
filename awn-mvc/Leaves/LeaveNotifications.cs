using System.Data;
using awn_mvc.Authentication;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Leaves;

public sealed partial class LeaveService
{
    private static async Task NotifyLeave(SqlConnection c,SqlTransaction t,AccountSession actor,Guid school,Guid request,DateOnly today,string decision,CancellationToken ct)
    {
        var recipients=decision=="submitted" ? "u.UserId<>@actor AND EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId WHERE ur.UserId=u.UserId AND ur.SchoolId=@s AND r.Code=l.ReviewRoleCode AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())) AND security.HasSchoolPermission(u.UserId,@s,'leave.decide')=1" : "u.PersonId=employee.PersonId AND security.HasSchoolPermission(u.UserId,@s,'leave.request')=1";
        await using var cmd=Command(c,t,"""
          INSERT learning.Notification(SchoolId,RecipientUserId,Title,Body)
          SELECT DISTINCT @s,u.UserId,@title,CONCAT(@prefix,CASE WHEN l.LeaveTypeCode='departure' THEN N'مغادرة' ELSE N'إجازة' END,N' للموظف/ة ',p.GivenName,N' ',p.FamilyName,N' من ',CONVERT(nvarchar(10),l.StartDate,23),N' إلى ',CONVERT(nvarchar(10),l.EndDate,23),CASE WHEN l.StartTimeLocal IS NULL THEN N'' ELSE CONCAT(N'، من ',CONVERT(nvarchar(5),l.StartTimeLocal,108),N' إلى ',CONVERT(nvarchar(5),l.EndTimeLocal,108)) END,N'. ',@ending)
          FROM attendance.LeaveRequest l JOIN people.EmployeeProfile employee ON employee.SchoolId=l.SchoolId AND employee.EmployeeId=l.EmployeeId JOIN people.Person p ON p.PersonId=employee.PersonId CROSS JOIN security.UserAccount u
          WHERE l.SchoolId=@s AND l.LeaveRequestId=@id AND u.Status='active'
           AND EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=u.UserId AND m.SchoolId=@s AND m.Status='active' AND @today BETWEEN m.ValidFrom AND COALESCE(m.ValidTo,'99991231')) AND
          """+" "+recipients+";",("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,request),("@actor",SqlDbType.UniqueIdentifier,actor.Id),("@today",SqlDbType.Date,today.ToDateTime(TimeOnly.MinValue)),
          ("@title",SqlDbType.NVarChar,decision=="submitted"?"طلب إجازة / مغادرة بانتظار قرارك":"قرار طلب الإجازة / المغادرة"),
          ("@prefix",SqlDbType.NVarChar,decision switch {"submitted"=>"طلب ","approved"=>"تمت الموافقة على طلب ","rejected"=>"تم رفض طلب ","cancelled"=>"تم إلغاء ",_=>"تحديث طلب "}),
          ("@ending",SqlDbType.NVarChar,decision=="submitted"?"راجع الطلب في قسم الإجازات والمغادرات للموافقة أو الرفض.":"تفاصيل القرار وملاحظته متاحة في صفحة طلباتك."));
        await cmd.ExecuteNonQueryAsync(ct);
    }
}

