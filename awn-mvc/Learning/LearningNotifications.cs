using System.Data;
using awn_mvc.Authentication;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Learning;
public sealed partial class LearningService
{
 private static async Task<string> Zone(SqlConnection c,Guid school,CancellationToken ct)
 {
  await using var cmd=Command(c,null,"SELECT TimeZoneId FROM core.School WHERE SchoolId=@s;",("@s",SqlDbType.UniqueIdentifier,school));var zone=(string)(await cmd.ExecuteScalarAsync(ct))!;return TimeZoneInfo.TryConvertWindowsIdToIanaId(zone,out var iana)?iana:zone;
 }
 public async Task<object> AssignmentOptions(AccountSession a,Guid school,CancellationToken ct)
 {
  Teacher(a);School(a,school);await using var c=accounts.Connect();await c.OpenAsync(ct);var scope=await Scope(c,null,a,school,Permission(a),ct);
  var records=await Rows(c,null,"SELECT ta.TeachingAssignmentId AS id,CONCAT(su.Name,N' / ',cl.Name,N' / ',term.Name) AS name,term.StartDate AS startDate,term.EndDate AS endDate FROM academic.TeachingAssignment ta JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId WHERE ta.SchoolId=@s AND ta.Status='active' AND term.Status IN('active','planned') AND y.Status IN('active','planned') AND "+TeacherAccess+" ORDER BY term.StartDate DESC,cl.Name;",ct,Ps(a,school,scope.Today));
  return new{records,timeZone=await Zone(c,school,ct)};
 }
 private static async Task<int> NotifyGuardians(SqlConnection c,SqlTransaction t,Guid school,Guid assignment,DateOnly today,CancellationToken ct)
 {
  // Summary only: guardians receive neither the assignment contents nor its private attachments.
  await using var cmd=Command(c,t,"""
   WITH recipients AS(
    SELECT DISTINCT u.UserId,st.StudentId,CONCAT(p.GivenName,N' ',p.FamilyName) AS StudentName,a.Title,su.Name AS SubjectName,a.DueAtLocal
    FROM learning.Assignment a JOIN academic.TeachingAssignment ta ON ta.SchoolId=a.SchoolId AND ta.TeachingAssignmentId=a.TeachingAssignmentId
    JOIN academic.Subject su ON su.SchoolId=ta.SchoolId AND su.SubjectId=ta.SubjectId
    JOIN people.StudentEnrollment en ON en.SchoolId=ta.SchoolId AND en.ClassSectionId=ta.ClassSectionId AND en.SchoolYearId=ta.SchoolYearId
    JOIN people.StudentProfile st ON st.SchoolId=en.SchoolId AND st.StudentId=en.StudentId JOIN people.Person p ON p.PersonId=st.PersonId
    JOIN people.StudentGuardian sg ON sg.SchoolId=st.SchoolId AND sg.StudentId=st.StudentId
    JOIN people.GuardianProfile gp ON gp.GuardianId=sg.GuardianId JOIN security.UserAccount u ON u.PersonId=gp.PersonId
    WHERE a.SchoolId=@s AND a.AssignmentId=@id AND a.Status='published' AND en.Status='active' AND @today BETWEEN en.StartDate AND COALESCE(en.EndDate,'99991231')
     AND sg.Status='active' AND @today BETWEEN sg.ValidFrom AND COALESCE(sg.ValidTo,'99991231') AND u.Status='active'
     AND EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=u.UserId AND m.SchoolId=@s AND m.MemberType='parent' AND m.Status='active' AND @today BETWEEN m.ValidFrom AND COALESCE(m.ValidTo,'99991231'))
     AND EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId WHERE ur.UserId=u.UserId AND ur.SchoolId=@s AND r.Code='parent' AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME()))
   )
   INSERT learning.Notification(SchoolId,RecipientUserId,Title,Body)
   SELECT @s,UserId,N'واجب جديد · '+SubjectName,CONCAT(N'للطالب/ة ',StudentName,N' واجب في مادة ',SubjectName,N': ',Title,N'. موعد التسليم ',CONVERT(nvarchar(10),DueAtLocal,23),N' الساعة ',CONVERT(nvarchar(5),DueAtLocal,108),N' بتوقيت المدرسة. تفاصيل الواجب ومرفقاته متاحة في حساب الطالب.') FROM recipients;
   """,("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,assignment),("@today",SqlDbType.Date,today.ToDateTime(TimeOnly.MinValue)));
  return await cmd.ExecuteNonQueryAsync(ct);
 }
}
