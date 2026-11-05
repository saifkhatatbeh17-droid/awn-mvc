param([ValidateSet('Enroll','DenyManage','DenyRead')][string]$Action,[guid]$ClassId,[string]$Username)
. (Join-Path $PSScriptRoot '../../scripts/output-paths.ps1')
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
$database=[string]$state.Database
if($database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'QA fixture cannot target a real database'}
$connection=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$database;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn isolated academic fixtures")
try{
 $connection.Open();$command=$connection.CreateCommand()
 if($Action -eq 'Enroll'){
  if($ClassId -eq [guid]::Empty){throw 'Class id required'}
  $command.Parameters.Add('@id',[Data.SqlDbType]::UniqueIdentifier).Value=$ClassId
  $command.Parameters.Add('@school',[Data.SqlDbType]::UniqueIdentifier).Value=[guid]$state.OtherSchoolId
  $command.CommandText=@'
SET XACT_ABORT ON;BEGIN TRANSACTION;
DECLARE @year uniqueidentifier,@start date;
SELECT @year=c.SchoolYearId,@start=y.StartDate FROM academic.ClassSection c JOIN core.SchoolYear y ON y.SchoolYearId=c.SchoolYearId WHERE c.ClassSectionId=@id AND c.SchoolId=@school AND c.Code=N'QA-CAP';
IF @year IS NULL THROW 52540,'Isolated capacity class missing.',1;
DECLARE @i int=1;
WHILE @i<=2 BEGIN
 DECLARE @person uniqueidentifier=NEWID(),@student uniqueidentifier=NEWID();
 INSERT people.Person(PersonId,GivenName,FamilyName) VALUES(@person,N'QA capacity',CONVERT(nvarchar(10),@i));
 INSERT people.StudentProfile(StudentId,SchoolId,PersonId,StudentNumber) VALUES(@student,@school,@person,N'QA-'+CONVERT(nvarchar(36),@student));
 INSERT people.StudentEnrollment(SchoolId,StudentId,SchoolYearId,ClassSectionId,StartDate) VALUES(@school,@student,@year,@id,@start);
 SET @i+=1;
END;
COMMIT;
'@
 }else{
  if($Username -notmatch '^awn\.academic\.qa\.[a-f0-9]{32}$'){throw 'Only temporary academic QA accounts may receive test denies'}
  $permission=if($Action -eq 'DenyManage'){'school.manage'}else{'school.read'}
  $command.Parameters.Add('@username',[Data.SqlDbType]::NVarChar,120).Value=$Username
  $command.Parameters.Add('@permission',[Data.SqlDbType]::VarChar,120).Value=$permission
  $command.CommandText=@'
INSERT security.RolePermissionScope(UserRoleId,PermissionId,Effect,Reason,ValidFrom,GrantedByUserId)
SELECT ur.UserRoleId,p.PermissionId,'deny',N'Isolated academic QA',SYSUTCDATETIME(),a.UserId
FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId
JOIN security.Permission p ON p.Code=@permission JOIN security.UserAccount a ON a.NormalizedUsername=N'AWN.ADMIN'
WHERE u.Username=@username AND ur.Status='active';
IF @@ROWCOUNT<>1 THROW 52541,'Expected exactly one QA role grant.',1;
'@
 }
 [void]$command.ExecuteNonQuery();Write-Output "PASS isolated academic fixture: $Action"
}finally{$connection.Dispose()}
