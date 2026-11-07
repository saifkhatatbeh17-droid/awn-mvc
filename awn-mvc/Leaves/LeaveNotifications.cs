using System.Data;
using awn_mvc.Authentication;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Leaves;

public sealed partial class LeaveService
{
    private static async Task NotifyLeave(SqlConnection c,SqlTransaction t,AccountSession actor,Guid school,Guid request,DateOnly today,string decision,CancellationToken ct)
    {
        var recipients=decision=="submitted" ? """
          u.UserId<>@actor AND(u.PersonId IS NULL OR u.PersonId<>employee.PersonId)
          AND EXISTS(
           SELECT 1 FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId
           JOIN core.School school ON school.SchoolId=@s
           JOIN security.Permission permission ON permission.Code='leave.decide'
           WHERE ur.UserId=u.UserId AND r.Code=l.ReviewRoleCode
            AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())
            AND(ur.SchoolId=@s OR(ur.SchoolId IS NULL AND ur.OrganizationId=school.OrganizationId)
             OR(r.Code='admin' AND ur.SchoolId IS NULL AND ur.OrganizationId IS NULL))
            AND(ur.SchoolId IS NULL OR EXISTS(SELECT 1 FROM security.SchoolMembership m
             WHERE m.UserId=u.UserId AND m.SchoolId=@s AND m.MemberType=r.Code AND m.Status='active'
              AND @today BETWEEN m.ValidFrom AND COALESCE(m.ValidTo,'99991231')))
            AND(EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=ur.RoleId AND rp.PermissionId=permission.PermissionId)
             OR EXISTS(SELECT 1 FROM security.RolePermissionScope ps WHERE ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=permission.PermissionId
              AND ps.Effect='allow' AND ps.ValidFrom<=SYSUTCDATETIME() AND(ps.ValidTo IS NULL OR ps.ValidTo>SYSUTCDATETIME())))
            AND NOT EXISTS(SELECT 1 FROM security.RolePermissionScope ps WHERE ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=permission.PermissionId
             AND ps.Effect='deny' AND ps.ValidFrom<=SYSUTCDATETIME() AND(ps.ValidTo IS NULL OR ps.ValidTo>SYSUTCDATETIME())))
          """ : """
          u.PersonId=employee.PersonId AND security.HasSchoolPermission(u.UserId,@s,'leave.request')=1
          AND EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=u.UserId AND m.SchoolId=@s AND m.Status='active'
           AND @today BETWEEN m.ValidFrom AND COALESCE(m.ValidTo,'99991231'))
          """;
        await using var cmd=Command(c,t,"""
          INSERT learning.Notification(SchoolId,RecipientUserId,Title,Body)
          SELECT DISTINCT @s,u.UserId,@title,CONCAT(@prefix,CASE WHEN l.LeaveTypeCode='departure' THEN N'مغادرة' ELSE N'إجازة' END,N' للموظف/ة ',p.GivenName,N' ',p.FamilyName,N' من ',CONVERT(nvarchar(10),l.StartDate,23),N' إلى ',CONVERT(nvarchar(10),l.EndDate,23),CASE WHEN l.StartTimeLocal IS NULL THEN N'' ELSE CONCAT(N'، من ',CONVERT(nvarchar(5),l.StartTimeLocal,108),N' إلى ',CONVERT(nvarchar(5),l.EndTimeLocal,108)) END,N'. ',@ending)
          FROM attendance.LeaveRequest l JOIN people.EmployeeProfile employee ON employee.SchoolId=l.SchoolId AND employee.EmployeeId=l.EmployeeId JOIN people.Person p ON p.PersonId=employee.PersonId CROSS JOIN security.UserAccount u
          WHERE l.SchoolId=@s AND l.LeaveRequestId=@id AND u.Status='active'
           AND(u.LockedUntilUtc IS NULL OR u.LockedUntilUtc<=SYSUTCDATETIME()) AND
          """+" "+recipients+";",("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,request),("@actor",SqlDbType.UniqueIdentifier,actor.Id),("@today",SqlDbType.Date,today.ToDateTime(TimeOnly.MinValue)),
          ("@title",SqlDbType.NVarChar,decision=="submitted"?"طلب إجازة / مغادرة بانتظار قرارك":"قرار طلب الإجازة / المغادرة"),
          ("@prefix",SqlDbType.NVarChar,decision switch {"submitted"=>"طلب ","approved"=>"تمت الموافقة على طلب ","rejected"=>"تم رفض طلب ","cancelled"=>"تم إلغاء ",_=>"تحديث طلب "}),
          ("@ending",SqlDbType.NVarChar,decision=="submitted"?"راجع الطلب في قسم الإجازات والمغادرات للموافقة أو الرفض.":"تفاصيل القرار وملاحظته متاحة في صفحة طلباتك."));
        await cmd.ExecuteNonQueryAsync(ct);
    }
}

