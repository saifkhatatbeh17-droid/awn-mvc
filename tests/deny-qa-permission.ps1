param([ValidatePattern('^awn\.auth\.qa\.[a-f0-9]{32}$')][string]$Username)
$ErrorActionPreference='Stop'
$c=New-Object System.Data.SqlClient.SqlConnection('Server=localhost;Database=Awn;Integrated Security=True;Encrypt=True;TrustServerCertificate=True')
try{$c.Open();$q=$c.CreateCommand();$q.Parameters.Add('@name',[Data.SqlDbType]::NVarChar,120).Value=$Username;$q.CommandText=@"
INSERT security.RolePermissionScope(UserRoleId,PermissionId,Effect,Reason,ValidFrom,GrantedByUserId)
SELECT ur.UserRoleId,p.PermissionId,'deny',N'QA permission denial',SYSUTCDATETIME(),a.UserId
FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId
JOIN security.Permission p ON p.Code='users.read'
JOIN security.UserAccount a ON a.NormalizedUsername=N'AWN.ADMIN'
WHERE u.Username=@name AND ur.Status='active';
IF @@ROWCOUNT<>1 THROW 52530,'Expected exactly one QA role grant.',1;
"@;[void]$q.ExecuteNonQuery()}finally{$c.Dispose()}
