param([ValidateSet('DenyManage','DenyRead','DenyGrades','Suspend','Restore')][string]$Action,[string]$Username)
. (Join-Path $PSScriptRoot '../../scripts/output-paths.ps1')
$ErrorActionPreference='Stop';$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$' -or $Username -notmatch '^awn\.links\.qa\.[a-f0-9]{32}$'){throw 'Isolated links QA context required'}
$c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
try{
 $c.Open();$cmd=$c.CreateCommand();$cmd.Parameters.Add('@username',[Data.SqlDbType]::NVarChar,120).Value=$Username
 if($Action -in @('Suspend','Restore')){$cmd.Parameters.Add('@status',[Data.SqlDbType]::VarChar,20).Value=$(if($Action -eq 'Suspend'){'suspended'}else{'active'});$cmd.CommandText="UPDATE m SET Status=@status FROM security.SchoolMembership m JOIN security.UserAccount u ON u.UserId=m.UserId WHERE u.Username=@username;IF @@ROWCOUNT<>1 THROW 52580,'Expected one isolated membership.',1;"}
 else{$cmd.Parameters.Add('@permission',[Data.SqlDbType]::VarChar,120).Value=$(switch($Action){'DenyManage'{'users.manage'}'DenyRead'{'users.read'}'DenyGrades'{'grades.read'}});$cmd.CommandText=@'
INSERT security.RolePermissionScope(UserRoleId,PermissionId,Effect,Reason,ValidFrom,GrantedByUserId)
SELECT ur.UserRoleId,p.PermissionId,'deny',N'Isolated school links QA',SYSUTCDATETIME(),a.UserId
FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId JOIN security.Permission p ON p.Code=@permission
JOIN security.UserAccount a ON a.NormalizedUsername=N'AWN.ADMIN' WHERE u.Username=@username AND ur.Status='active';
IF @@ROWCOUNT<>1 THROW 52581,'Expected one isolated grant.',1;
'@}
 [void]$cmd.ExecuteNonQuery()
}finally{$c.Dispose()}
