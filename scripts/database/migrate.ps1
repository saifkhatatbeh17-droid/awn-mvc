param(
 [string]$Server='localhost',
 [ValidatePattern('^(Awn|Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}|Awn_InstallValidation_20261030|Awn_BusinessRulesValidation_20261030|Awn_DeliveryRestore_20261030|Awn_ReleaseAuditUtf8_20261030|Awn_Fresh_20261031|Awn_FinalRestore_20261031|Awn_SQLAcceptance_20261031|Awn_MigrationTest_20261031)$')][string]$Database='Awn',
 [ValidateRange(1,999)][int]$TargetVersion=999,
 [ValidateRange(0,21)][int]$AdoptVerifiedBaseline=0,
 [string]$TestMigrationDirectory='',
 [ValidateRange(0,21)][int]$TestBaselineFailAfter=0
)
$ErrorActionPreference='Stop'
if($TestBaselineFailAfter -gt 0 -and $Database -ne 'Awn_MigrationTest_20261031'){throw 'Failure injection is allowed only on the isolated migration test database.'}
$awnRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$awnMigrationDirectory=Join-Path $awnRoot 'database/migrations'
if($TestMigrationDirectory){
 if($Database -ne 'Awn_MigrationTest_20261031'){throw 'Test migration source requires the isolated migration harness database.'}
 $awnMigrationDirectory=[IO.Path]::GetFullPath($TestMigrationDirectory)
 if(-not $awnMigrationDirectory.StartsWith(([IO.Path]::GetFullPath((Join-Path $awnRoot '../أرشيف عون/artifacts')))+[IO.Path]::DirectorySeparatorChar)){throw 'Test migration source must be inside the external Awn archive artifacts folder.'}
}
$awnFiles=@(Get-ChildItem -LiteralPath $awnMigrationDirectory -File | Where-Object Name -Match '^\d{3}_[a-z_]+\.sql$' | Sort-Object Name)
$awnConnection=New-Object System.Data.SqlClient.SqlConnection("Server=$Server;Initial Catalog=$Database;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn migrations")
function Invoke-AwnSql([string]$Sql,$Transaction=$null){
 $awnCmd=$awnConnection.CreateCommand();$awnCmd.CommandText=$Sql;$awnCmd.CommandTimeout=120
 if($Transaction){$awnCmd.Transaction=$Transaction}
 try{return $awnCmd.ExecuteNonQuery()}finally{$awnCmd.Dispose()}
}
. (Join-Path $PSScriptRoot 'legacy-migration-hashes.ps1')
try{
 $awnConnection.Open()
 [void](Invoke-AwnSql "DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource=N'Awn.SchemaMigration',@LockMode='Exclusive',@LockOwner='Session',@LockTimeout=10000; IF @r<0 THROW 51800,'Another migration runner is active.',1;")
 $awnHasLedger=$awnConnection.CreateCommand();$awnHasLedger.CommandText="SELECT COUNT(*) FROM sys.tables WHERE object_id=OBJECT_ID(N'core.SchemaMigration')";$awnLedgerExists=[int]$awnHasLedger.ExecuteScalar();$awnHasLedger.Dispose()
 if(-not $awnLedgerExists){
  $awnCountCmd=$awnConnection.CreateCommand();$awnCountCmd.CommandText='SELECT COUNT(*) FROM sys.tables WHERE is_ms_shipped=0';$awnCount=[int]$awnCountCmd.ExecuteScalar();$awnCountCmd.Dispose()
  if($awnCount -gt 0 -and $AdoptVerifiedBaseline -eq 0){throw 'Existing database needs an explicitly verified baseline. Do not infer migration history from table counts.'}
  if($awnCount -eq 0 -and $AdoptVerifiedBaseline -gt 0){throw 'Cannot adopt history on an empty database.'}
  if($awnCount -eq 0){[void](Invoke-AwnSql "IF SCHEMA_ID(N'core') IS NULL EXEC(N'CREATE SCHEMA core AUTHORIZATION dbo');")}
  $awnBaselineTransaction=$awnConnection.BeginTransaction()
  try{
  [void](Invoke-AwnSql "CREATE TABLE core.SchemaMigration(Version int NOT NULL CONSTRAINT PK_SchemaMigration PRIMARY KEY,FileName nvarchar(180) NOT NULL,FileHash binary(32) NOT NULL,AppliedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_SchemaMigration_Applied DEFAULT SYSUTCDATETIME(),ApplicationMode varchar(12) NOT NULL CONSTRAINT CK_SchemaMigration_Mode CHECK(ApplicationMode IN ('executed','adopted')));" $awnBaselineTransaction)
  foreach($awnBaselineFile in $awnFiles){
   $awnBaselineVersion=[int]$awnBaselineFile.Name.Substring(0,3)
   if($awnBaselineVersion -gt $AdoptVerifiedBaseline){continue}
   $awnBaselineHash=(Get-FileHash -LiteralPath $awnBaselineFile.FullName -Algorithm SHA256).Hash
   $awnCmd=$awnConnection.CreateCommand();$awnCmd.Transaction=$awnBaselineTransaction
   $awnCmd.CommandText='INSERT core.SchemaMigration(Version,FileName,FileHash,ApplicationMode) VALUES(@v,@f,CONVERT(binary(32),@h,2),''adopted'')'
   [void]$awnCmd.Parameters.AddWithValue('@v',$awnBaselineVersion);[void]$awnCmd.Parameters.AddWithValue('@f',$awnBaselineFile.Name);[void]$awnCmd.Parameters.AddWithValue('@h',$awnBaselineHash)
   [void]$awnCmd.ExecuteNonQuery();$awnCmd.Dispose()
   if($TestBaselineFailAfter -eq $awnBaselineVersion){throw 'Intentional atomic baseline failure'}
  }
  $awnBaselineTransaction.Commit()
  }catch{try{$awnBaselineTransaction.Rollback()}catch{};throw}finally{$awnBaselineTransaction.Dispose()}
 }elseif($AdoptVerifiedBaseline -gt 0){throw 'Baseline adoption is allowed only before a ledger exists.'}
 foreach($awnFile in $awnFiles){
  $awnVersion=[int]$awnFile.Name.Substring(0,3)
  if($awnVersion -gt $TargetVersion){continue}
  $awnHash=(Get-FileHash -LiteralPath $awnFile.FullName -Algorithm SHA256).Hash
  $awnCmd=$awnConnection.CreateCommand();$awnCmd.CommandText='SELECT FileName,CONVERT(varchar(64),FileHash,2) Hash FROM core.SchemaMigration WHERE Version=@v';[void]$awnCmd.Parameters.AddWithValue('@v',$awnVersion)
  $awnReader=$awnCmd.ExecuteReader();$awnRecorded=$null
  if($awnReader.Read()){$awnRecorded=@([string]$awnReader['FileName'],[string]$awnReader['Hash'])};$awnReader.Dispose();$awnCmd.Dispose()
  if($awnRecorded){
   if($awnRecorded[0] -cne $awnFile.Name){throw "Immutable migration changed: $($awnFile.Name)"}
   if($awnRecorded[1] -ne $awnHash){
    if(!(Test-AwnLegacyLineEndingHash $awnFile.Name $awnRecorded[1] ([IO.File]::ReadAllBytes($awnFile.FullName)))){throw "Immutable migration changed: $($awnFile.Name)"}
    Write-Output "Verified $($awnFile.Name) (known legacy line endings)"
   }else{Write-Output "Verified $($awnFile.Name)"}
   continue
  }
  $awnTransaction=$awnConnection.BeginTransaction()
  try{
   if($awnVersion -gt $AdoptVerifiedBaseline){
    $awnText=[IO.File]::ReadAllText($awnFile.FullName)
    foreach($awnBatch in [regex]::Split($awnText,'(?im)^\s*GO\s*(?:--[^\r\n]*)?\r?$')){if($awnBatch.Trim()){[void](Invoke-AwnSql $awnBatch $awnTransaction)}}
   }
   $awnMode=if($awnVersion -le $AdoptVerifiedBaseline){'adopted'}else{'executed'}
   $awnCmd=$awnConnection.CreateCommand();$awnCmd.Transaction=$awnTransaction;$awnCmd.CommandText='INSERT core.SchemaMigration(Version,FileName,FileHash,ApplicationMode) VALUES(@v,@f,CONVERT(binary(32),@h,2),@m)'
   [void]$awnCmd.Parameters.AddWithValue('@v',$awnVersion);[void]$awnCmd.Parameters.AddWithValue('@f',$awnFile.Name);[void]$awnCmd.Parameters.AddWithValue('@h',$awnHash);[void]$awnCmd.Parameters.AddWithValue('@m',$awnMode)
   [void]$awnCmd.ExecuteNonQuery();$awnCmd.Dispose();$awnTransaction.Commit();Write-Output "$awnMode $($awnFile.Name)"
  }catch{try{$awnTransaction.Rollback()}catch{};throw}finally{$awnTransaction.Dispose()}
 }
}finally{if($awnConnection.State -eq 'Open'){$awnConnection.Close()};$awnConnection.Dispose()}
