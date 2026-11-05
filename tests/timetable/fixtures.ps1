param([ValidateSet('History','DenyManage','DenyRead')][string]$Action,[guid]$LessonId,[guid]$EnrollmentId,[string]$Date,[string]$Username)
. (Join-Path $PSScriptRoot '../../scripts/output-paths.ps1')
$ErrorActionPreference='Stop';$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'));$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Only isolated timetable QA allowed'}
$c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
try{$c.Open();$cmd=$c.CreateCommand()
 if($Action -eq 'History'){
  $cmd.Parameters.Add('@lesson',[Data.SqlDbType]::UniqueIdentifier).Value=$LessonId;$cmd.Parameters.Add('@enrollment',[Data.SqlDbType]::UniqueIdentifier).Value=$EnrollmentId;$cmd.Parameters.Add('@date',[Data.SqlDbType]::Date).Value=[datetime]::ParseExact($Date,'yyyy-MM-dd',[Globalization.CultureInfo]::InvariantCulture)
  $cmd.CommandText=@'
SET XACT_ABORT ON;BEGIN TRANSACTION;
DECLARE @school uniqueidentifier,@class uniqueidentifier,@period uniqueidentifier,@user uniqueidentifier,@session uniqueidentifier=NEWID();
SELECT @school=l.SchoolId,@class=a.ClassSectionId,@period=l.PeriodId FROM academic.TimetableLesson l JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.PeriodDefinition p ON p.PeriodId=l.PeriodId WHERE l.TimetableLessonId=@lesson AND p.Code=N'TT-P1';
IF @school IS NULL OR NOT EXISTS(SELECT 1 FROM people.StudentEnrollment e JOIN people.StudentProfile s ON s.StudentId=e.StudentId WHERE e.EnrollmentId=@enrollment AND e.ClassSectionId=@class AND s.StudentNumber=N'TT-ST') THROW 52590,'Expected isolated timetable fixture.',1;
SELECT @user=UserId FROM security.UserAccount WHERE NormalizedUsername=N'AWN.ADMIN';
INSERT attendance.AttendanceSession(AttendanceSessionId,SchoolId,SessionDate,SessionType,ClassSectionId,PeriodId,TakenByUserId) VALUES(@session,@school,@date,'student_class',@class,@period,@user);
INSERT attendance.StudentAttendance(AttendanceSessionId,SchoolId,EnrollmentId,StatusCode,RecordedByUserId) VALUES(@session,@school,@enrollment,'present',@user);COMMIT;
'@
 }else{
  if($Username -notmatch '^awn\.timetable\.qa\.[a-f0-9]{32}$'){throw 'Only temporary timetable QA user may receive denies'}
  $cmd.Parameters.Add('@username',[Data.SqlDbType]::NVarChar,120).Value=$Username;$cmd.Parameters.Add('@permission',[Data.SqlDbType]::VarChar,120).Value=$(if($Action -eq 'DenyManage'){'school.manage'}else{'school.read'})
  $cmd.CommandText=@'
INSERT security.RolePermissionScope(UserRoleId,PermissionId,Effect,Reason,ValidFrom,GrantedByUserId)
SELECT ur.UserRoleId,p.PermissionId,'deny',N'Isolated timetable QA',SYSUTCDATETIME(),a.UserId FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId JOIN security.Permission p ON p.Code=@permission JOIN security.UserAccount a ON a.NormalizedUsername=N'AWN.ADMIN' WHERE u.Username=@username AND ur.Status='active';IF @@ROWCOUNT<>1 THROW 52591,'Expected one isolated role grant.',1;
'@
 }
 [void]$cmd.ExecuteNonQuery()
}finally{$c.Dispose()}
