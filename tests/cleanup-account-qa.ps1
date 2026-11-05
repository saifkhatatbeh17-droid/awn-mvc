param([ValidatePattern('^awn\.auth\.qa\.[a-f0-9]{32}$')][string]$Username)
$ErrorActionPreference='Stop'
$c=New-Object System.Data.SqlClient.SqlConnection('Server=localhost;Database=Awn;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn account QA cleanup')
try{$c.Open();$q=$c.CreateCommand();$q.Parameters.Add('@name',[Data.SqlDbType]::NVarChar,120).Value=$Username;$q.CommandText=@"
SET XACT_ABORT ON;BEGIN TRANSACTION;
DECLARE @user uniqueidentifier,@person uniqueidentifier;
SELECT @user=UserId,@person=PersonId FROM security.UserAccount WHERE Username=@name;
DELETE security.SchoolMembership WHERE UserId=@user;
DELETE ps FROM security.RolePermissionScope ps JOIN security.UserRole ur ON ur.UserRoleId=ps.UserRoleId WHERE ur.UserId=@user;
DELETE security.UserRole WHERE UserId=@user;
DELETE security.UserAccount WHERE UserId=@user;
IF NOT EXISTS(SELECT 1 FROM security.UserAccount WHERE PersonId=@person) DELETE people.Person WHERE PersonId=@person;
COMMIT;
"@;[void]$q.ExecuteNonQuery()}finally{$c.Dispose()}
