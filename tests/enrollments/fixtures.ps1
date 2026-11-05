param([ValidateSet('Attendance','DenyManage','DenyRead')][string]$Action,[guid]$EnrollmentId,[string]$Username)
. (Join-Path $PSScriptRoot '../../scripts/output-paths.ps1')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Isolated QA database required'}
$c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
try{
 $c.Open();$cmd=$c.CreateCommand()
 if($Action -eq 'Attendance'){
  $cmd.Parameters.Add('@id',[Data.SqlDbType]::UniqueIdentifier).Value=$EnrollmentId
  $cmd.Parameters.Add('@school',[Data.SqlDbType]::UniqueIdentifier).Value=[guid]$state.PrimarySchoolId
  $cmd.CommandText=@'
SET XACT_ABORT ON;BEGIN TRANSACTION;
DECLARE @class uniqueidentifier,@user uniqueidentifier,@session uniqueidentifier=NEWID();
SELECT @class=e.ClassSectionId FROM people.StudentEnrollment e JOIN people.StudentProfile s ON s.StudentId=e.StudentId
WHERE e.EnrollmentId=@id AND e.SchoolId=@school AND s.StudentNumber=N'E-1';
IF @class IS NULL THROW 52570,'Expected isolated enrollment fixture.',1;
SELECT @user=UserId FROM security.UserAccount WHERE NormalizedUsername=N'AWN.ADMIN';
INSERT attendance.AttendanceSession(AttendanceSessionId,SchoolId,SessionDate,SessionType,ClassSectionId,TakenByUserId)
VALUES(@session,@school,'20501015','student_class',@class,@user);
INSERT attendance.StudentAttendance(AttendanceSessionId,SchoolId,EnrollmentId,StatusCode,RecordedByUserId)
VALUES(@session,@school,@id,'present',@user);
COMMIT;
'@
 }else{
  if($Username -notmatch '^awn\.enrollment\.qa\.[a-f0-9]{32}$'){throw 'Temporary enrollment account required'}
  $permission=if($Action -eq 'DenyManage'){'users.manage'}else{'users.read'}
  $cmd.Parameters.Add('@username',[Data.SqlDbType]::NVarChar,120).Value=$Username
  $cmd.Parameters.Add('@permission',[Data.SqlDbType]::VarChar,120).Value=$permission
  $cmd.CommandText=@'
INSERT security.RolePermissionScope(UserRoleId,PermissionId,Effect,Reason,ValidFrom,GrantedByUserId)
SELECT ur.UserRoleId,p.PermissionId,'deny',N'Isolated enrollment QA',SYSUTCDATETIME(),a.UserId
FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId
JOIN security.Permission p ON p.Code=@permission JOIN security.UserAccount a ON a.NormalizedUsername=N'AWN.ADMIN'
WHERE u.Username=@username AND ur.Status='active';
IF @@ROWCOUNT<>1 THROW 52571,'Expected one isolated account grant.',1;
'@
 }
 [void]$cmd.ExecuteNonQuery()
}finally{$c.Dispose()}
