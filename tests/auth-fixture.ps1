param([ValidateSet('Create','Suspend','Activate','Revoke','Cleanup')][string]$Action,[ValidatePattern('^awn\.auth\.qa\.[a-f0-9]{32}$')][string]$Username)
$ErrorActionPreference='Stop'
$connection=New-Object System.Data.SqlClient.SqlConnection('Server=localhost;Initial Catalog=Awn;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn isolated auth QA')
try{
 $connection.Open();$command=$connection.CreateCommand()
 $command.Parameters.Add('@name',[Data.SqlDbType]::NVarChar,120).Value=$Username
 $command.Parameters.Add('@normalized',[Data.SqlDbType]::NVarChar,120).Value=$Username.ToUpperInvariant()
 $command.CommandText=switch($Action){
  Create {@'
SET XACT_ABORT ON;BEGIN TRANSACTION;
DECLARE @id uniqueidentifier=NEWID();
IF EXISTS(SELECT 1 FROM security.UserAccount WHERE NormalizedUsername=@normalized) THROW 52510,'QA account already exists.',1;
INSERT security.UserAccount(UserId,Username,NormalizedUsername,CredentialHash,CredentialScheme,Status)
SELECT @id,@name,@normalized,CredentialHash,CredentialScheme,'active' FROM security.UserAccount WHERE NormalizedUsername=N'AWN.ADMIN';
IF @@ROWCOUNT<>1 THROW 52511,'QA requires the approved initial account.',1;
INSERT security.UserRole(UserId,RoleId) SELECT @id,RoleId FROM security.Role WHERE Code='teacher';
COMMIT;
'@}
  Suspend {"UPDATE security.UserAccount SET Status='disabled' WHERE Username=@name;"}
  Activate {"UPDATE security.UserAccount SET Status='active',FailedSignInCount=0,LockedUntilUtc=NULL WHERE Username=@name;"}
  Revoke {"UPDATE ur SET Status='revoked' FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId WHERE u.Username=@name;"}
  Cleanup {@'
SET XACT_ABORT ON;BEGIN TRANSACTION;
DELETE ur FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId WHERE u.Username=@name;
DELETE security.UserAccount WHERE Username=@name;
COMMIT;
'@}
 }
 [void]$command.ExecuteNonQuery();Write-Output "PASS isolated QA fixture $Action"
}finally{$connection.Dispose()}
