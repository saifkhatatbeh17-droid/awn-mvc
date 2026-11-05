param([ValidateSet('AddContext','RevokeContext')][string]$Action,[ValidatePattern('^awn\.links\.qa\.[a-f0-9]{32}$')][string]$Username)
. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Isolated QA database required.'}
$c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
try{$c.Open();$cmd=$c.CreateCommand();[void]$cmd.Parameters.AddWithValue('@username',$Username);[void]$cmd.Parameters.AddWithValue('@school',[guid]$state.PrimarySchoolId)
 $cmd.CommandText=if($Action -eq 'AddContext'){@'
SET XACT_ABORT ON;BEGIN TRANSACTION;
DECLARE @user uniqueidentifier=(SELECT UserId FROM security.UserAccount WHERE Username=@username),@grant uniqueidentifier=NEWID();
IF @user IS NULL THROW 52564,'QA user missing.',1;
INSERT security.UserRole(UserRoleId,UserId,RoleId,OrganizationId,SchoolId) SELECT @grant,@user,r.RoleId,s.OrganizationId,s.SchoolId FROM security.Role r CROSS JOIN core.School s WHERE r.Code='principal' AND s.SchoolId=@school;
INSERT security.SchoolMembership(UserId,SchoolId,MemberType) VALUES(@user,@school,'principal');
COMMIT;SELECT CONVERT(nvarchar(36),@grant);
'@}else{@'
SET XACT_ABORT ON;BEGIN TRANSACTION;
UPDATE ur SET Status='revoked' FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId JOIN security.Role r ON r.RoleId=ur.RoleId WHERE u.Username=@username AND r.Code='principal';
UPDATE m SET Status='ended' FROM security.SchoolMembership m JOIN security.UserAccount u ON u.UserId=m.UserId WHERE u.Username=@username AND m.MemberType='principal';COMMIT;SELECT N'done';
'@};$cmd.ExecuteScalar()
}finally{$c.Dispose()}
