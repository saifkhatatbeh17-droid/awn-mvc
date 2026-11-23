. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$migrationFiles=@(Get-ChildItem -LiteralPath (Join-Path $root 'database/migrations') -File | Where-Object Name -match '^\d{3}_[a-z_]+\.sql$' | Sort-Object Name)
$migrationCount=$migrationFiles.Count
if($migrationCount -lt 2){throw 'At least two migrations are required for rollback/resume acceptance.'}
for($n=0;$n -lt $migrationCount;$n++){if([int]$migrationFiles[$n].Name.Substring(0,3) -ne $n+1){throw 'Migration sequence is not contiguous.'}}
$owned=New-Object 'System.Collections.Generic.List[string]'
$master=New-Object System.Data.SqlClient.SqlConnection('Server=localhost;Database=master;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn fresh workflow verification')
function Sql($connection,[string]$text){$cmd=$connection.CreateCommand();$cmd.CommandText=$text;$cmd.CommandTimeout=180;return $cmd}
function Quote([string]$text){return "N'"+$text.Replace("'","''")+"'"}
function MarkQa([string]$name){
 if($name -notin @('Awn_InstallValidation_20261030','Awn_BusinessRulesValidation_20261030') -and $name -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Invalid owned QA name'}
 $cmd=Sql $master ("IF EXISTS(SELECT 1 FROM ["+$name+"].sys.extended_properties WHERE class=0 AND name=N'Awn.QaRunToken') EXEC ["+$name+"].sys.sp_updateextendedproperty @name=N'Awn.QaRunToken',@value="+(Quote $runToken)+";ELSE EXEC ["+$name+"].sys.sp_addextendedproperty @name=N'Awn.QaRunToken',@value="+(Quote $runToken)+";");[void]$cmd.ExecuteNonQuery()
}
function New-QaName{return 'Awn_AcademicQA_'+(Get-Date -Format 'yyyyMMdd_HHmmss')+'_'+([guid]::NewGuid().ToString('N').Substring(0,6))}
function Fingerprint($c,[bool]$NoTime=$false){
 $parts=New-Object 'System.Collections.Generic.List[string]'
 $cmd=Sql $c ([IO.File]::ReadAllText((Join-Path $root 'database/scripts/validation/EXPORT-ERD-METADATA.sql')));$reader=$cmd.ExecuteReader();$json='';while($reader.Read()){$json+=$reader.GetString(0)};$reader.Close();$parts.Add($json)
 $cmd=Sql $c "SELECT SCHEMA_NAME(o.schema_id) AS [schema],o.name,o.type,sm.definition FROM sys.objects o JOIN sys.sql_modules sm ON sm.object_id=o.object_id WHERE o.is_ms_shipped=0 ORDER BY [schema],o.name,o.type FOR JSON PATH;";$reader=$cmd.ExecuteReader();$json='';while($reader.Read()){$json+=$reader.GetString(0)};$reader.Close();$parts.Add($json)
 $cmd=Sql $c "SELECT SCHEMA_NAME(o.schema_id) AS [schema],o.name AS [table],CASE WHEN cc.is_system_named=1 THEN NULL ELSE cc.name END AS name,cc.definition,cc.is_disabled,cc.is_not_trusted FROM sys.check_constraints cc JOIN sys.objects o ON o.object_id=cc.parent_object_id ORDER BY [schema],[table],cc.name FOR JSON PATH;";$reader=$cmd.ExecuteReader();$json='';while($reader.Read()){$json+=$reader.GetString(0)};$reader.Close();$parts.Add($json)
 $cmd=Sql $c "SELECT SCHEMA_NAME(o.schema_id) AS [schema],o.name AS [table],c.name AS [column],CASE WHEN dc.is_system_named=1 THEN NULL ELSE dc.name END AS name,dc.definition,c.collation_name FROM sys.columns c JOIN sys.objects o ON o.object_id=c.object_id LEFT JOIN sys.default_constraints dc ON dc.object_id=c.default_object_id WHERE o.type='U' AND o.is_ms_shipped=0 ORDER BY [schema],[table],c.column_id FOR JSON PATH;";$reader=$cmd.ExecuteReader();$json='';while($reader.Read()){$json+=$reader.GetString(0)};$reader.Close();$parts.Add($json)
 $cmd=Sql $c "SELECT SCHEMA_NAME(o.schema_id) AS [schema],o.name AS [table],i.name,i.type_desc,i.is_unique,i.is_primary_key,i.is_unique_constraint,i.is_disabled,i.filter_definition,c.name AS [column],ic.key_ordinal,ic.is_descending_key,ic.is_included_column FROM sys.indexes i JOIN sys.objects o ON o.object_id=i.object_id LEFT JOIN sys.index_columns ic ON ic.object_id=i.object_id AND ic.index_id=i.index_id LEFT JOIN sys.columns c ON c.object_id=ic.object_id AND c.column_id=ic.column_id WHERE o.type='U' AND o.is_ms_shipped=0 ORDER BY [schema],[table],i.index_id,ic.index_column_id FOR JSON PATH;";$reader=$cmd.ExecuteReader();$json='';while($reader.Read()){$json+=$reader.GetString(0)};$reader.Close();$parts.Add($json)
 foreach($sql in @('SELECT Code,Name,IsSystemRole FROM security.Role ORDER BY Code FOR JSON PATH;','SELECT Version,FileName,CONVERT(varchar(64),FileHash,2) AS FileHash,AppliedAtUtc,ApplicationMode FROM core.SchemaMigration ORDER BY Version FOR JSON PATH;','SELECT Code,Description FROM security.Permission ORDER BY Code FOR JSON PATH;','SELECT r.Code AS role,p.Code AS permission FROM security.RolePermission rp JOIN security.Role r ON r.RoleId=rp.RoleId JOIN security.Permission p ON p.PermissionId=rp.PermissionId ORDER BY r.Code,p.Code FOR JSON PATH;')){if($NoTime){$sql=$sql.Replace(',AppliedAtUtc','')};$cmd=Sql $c $sql;$reader=$cmd.ExecuteReader();$json='';while($reader.Read()){$json+=$reader.GetString(0)};$reader.Close();$parts.Add($json)}
 # SQL Server names unnamed constraints randomly per database (e.g. FK__HomeroomA__Assig__1BD30ED5), and module
 # bodies from migrations 040-049 differ only in line endings. Neither is a schema difference, so both are
 # normalised before hashing; every other name, column, definition and seed row is still compared exactly.
 for($i=0;$i -lt $parts.Count;$i++){$parts[$i]=[regex]::Replace($parts[$i],'\b(PK|FK|UQ|DF|CK)__[A-Za-z0-9_]+?__[0-9A-F]{8,16}\b','$1__SYSTEM_NAMED').Replace('\r\n','\n').Replace('\r','\n')}
 [IO.File]::WriteAllText((Join-Path (Get-AwnReportRoot) ("artifacts/fingerprint-"+$c.Database+"-"+$NoTime+".json")),($parts|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
 $hash=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes(($parts -join "`n"))))).Replace('-','')}finally{$hash.Dispose()}
}
$runToken=[guid]::NewGuid().ToString('N')
$result=$null
try{
 $master.Open();$fresh='Awn_InstallValidation_20261030';$installerDatabase='Awn_BusinessRulesValidation_20261030';$restore=New-QaName
 foreach($name in @($fresh,$installerDatabase,$restore)){if($name -notin @('Awn_InstallValidation_20261030','Awn_BusinessRulesValidation_20261030') -and $name -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Invalid fresh QA name'};$cmd=Sql $master ("IF DB_ID("+(Quote $name)+") IS NOT NULL THROW 52567,'QA name already exists.',1;");[void]$cmd.ExecuteNonQuery()}
 $cmd=Sql $master ('CREATE DATABASE ['+$fresh+'];');[void]$cmd.ExecuteNonQuery();MarkQa $fresh;$owned.Add($fresh)
 & (Join-Path $root 'scripts/database/migrate.ps1') -Database $fresh -TargetVersion ($migrationCount-1) | Out-File (Join-Path (Get-AwnReportRoot) 'artifacts/workflow-fresh-install.log') -Encoding utf8
 $c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$fresh;Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
 try{$c.Open();$before=Fingerprint $c;$t=$c.BeginTransaction();$failed=$false
  try{foreach($batch in [regex]::Split([IO.File]::ReadAllText($migrationFiles[-1].FullName),'(?im)^\s*GO\s*\r?$')){if($batch.Trim()){$cmd=Sql $c $batch;$cmd.Transaction=$t;[void]$cmd.ExecuteNonQuery()}};throw 'QA deliberate failure after the entire migration body'}catch{if($_.Exception.Message -notlike '*QA deliberate failure*'){throw};$failed=$true;$t.Rollback()}finally{$t.Dispose()}
  if(-not $failed -or (Fingerprint $c) -ne $before){throw 'Migration rollback did not restore the full schema and permission baseline'}
 }finally{$c.Dispose()}
 & (Join-Path $root 'scripts/database/migrate.ps1') -Database $fresh | Out-File (Join-Path (Get-AwnReportRoot) 'artifacts/workflow-resume-install.log') -Encoding utf8
 & (Join-Path $root 'scripts/database/migrate.ps1') -Database $fresh | Out-File (Join-Path (Get-AwnReportRoot) 'artifacts/workflow-repeat-install.log') -Encoding utf8
 $c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$fresh;Integrated Security=True;Encrypt=True;TrustServerCertificate=True");try{$c.Open();$sourceHash=Fingerprint $c;$cmd=Sql $c 'SELECT COUNT(*) FROM core.SchemaMigration;';if([int]$cmd.ExecuteScalar() -ne $migrationCount){throw 'Fresh install migration count mismatch'}}finally{$c.Dispose()}
 $cmd=Sql $master "SELECT CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultBackupPath'));";$backupRoot=[string]$cmd.ExecuteScalar();if(-not $backupRoot){throw 'SQL backup path unavailable'};$backup=[IO.Path]::GetFullPath((Join-Path $backupRoot ($fresh+'-'+$runToken+'.bak')))
 $cmd=Sql $master ('BACKUP DATABASE ['+$fresh+'] TO DISK='+(Quote $backup)+' WITH COPY_ONLY,CHECKSUM;RESTORE VERIFYONLY FROM DISK='+(Quote $backup)+' WITH CHECKSUM;');[void]$cmd.ExecuteNonQuery()
 $cmd=Sql $master "SELECT CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultDataPath'));";$dataRoot=[IO.Path]::GetFullPath([string]$cmd.ExecuteScalar()).TrimEnd('\')
 $cmd=Sql $master ('RESTORE FILELISTONLY FROM DISK='+(Quote $backup)+';');$reader=$cmd.ExecuteReader();$files=@();while($reader.Read()){$files+=@{LogicalName=$reader['LogicalName'];Type=$reader['Type']}};$reader.Close();$moves=@();$i=0
 foreach($file in $files){$ext=if($file.Type -eq 'L'){'.ldf'}elseif($i -eq 0){'.mdf'}else{'.ndf'};$physical=[IO.Path]::GetFullPath((Join-Path $dataRoot ($restore+'_'+$i+$ext)));if(-not $physical.StartsWith($dataRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Restore path escaped SQL data directory'};$moves+='MOVE '+(Quote $file.LogicalName)+' TO '+(Quote $physical);$i++}
 $cmd=Sql $master ('RESTORE DATABASE ['+$restore+'] FROM DISK='+(Quote $backup)+' WITH '+($moves -join ',')+',CHECKSUM,RECOVERY;');[void]$cmd.ExecuteNonQuery();MarkQa $restore;$owned.Add($restore)
 $c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$restore;Integrated Security=True;Encrypt=True;TrustServerCertificate=True");try{$c.Open();$restoredHash=Fingerprint $c;if($sourceHash -ne $restoredHash){throw 'Restored schema/modules/seed data/migration ledger differ'};$cmd=Sql $c 'DBCC CHECKDB WITH NO_INFOMSGS,ALL_ERRORMSGS;';$reader=$cmd.ExecuteReader();if($reader.HasRows){throw 'Restored database consistency errors'};$reader.Close()}finally{$c.Dispose()}

 $cmd=Sql $master ('CREATE DATABASE ['+$installerDatabase+'];');[void]$cmd.ExecuteNonQuery();MarkQa $installerDatabase;$owned.Add($installerDatabase)
 $installSql=[IO.File]::ReadAllText((Join-Path $root 'database/scripts/INSTALL-AWN.sql')).Replace('USE [Awn];','USE ['+$installerDatabase+'];').Replace("@ExpectedDatabase sysname=N'Awn'","@ExpectedDatabase sysname=N'"+$installerDatabase+"'")
 $installSql=[regex]::Replace($installSql,'(?im)^\s*GO\s*\r?$','')
 $c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$installerDatabase;Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
 try{$c.Open();$injected=$installSql.Replace(' IF @@TRANCOUNT<>1 THROW'," THROW 52571,'QA deliberate atomic install failure',1;"+[Environment]::NewLine+" IF @@TRANCOUNT<>1 THROW");$failed=$false
  try{$cmd=Sql $c $injected;[void]$cmd.ExecuteNonQuery()}catch{if($_.Exception.Message -notlike '*QA deliberate atomic install failure*'){throw};$failed=$true}
  $cmd=Sql $c 'SELECT COUNT(*) FROM sys.tables WHERE is_ms_shipped=0;';if(-not $failed -or [int]$cmd.ExecuteScalar() -ne 0){throw 'Atomic installer left partial tables after failure'}
  $cmd=Sql $c $installSql;[void]$cmd.ExecuteNonQuery();$installerHash=Fingerprint $c $true
 }finally{$c.Dispose()}
 $c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$fresh;Integrated Security=True;Encrypt=True;TrustServerCertificate=True");try{$c.Open();$migrationSchemaHash=Fingerprint $c $true;if($migrationSchemaHash -ne $installerHash){throw 'Generated installer differs from migration runner schema or seed data'}}finally{$c.Dispose()}

 $result=[ordered]@{atomicInstaller='PASS';atomicInstallerRollback='PASS';installerMatchesMigrations='PASS';verifiedAt=(Get-Date -Format o);migrations=$migrationCount;freshInstall='PASS';rollbackAfterFullMigration='PASS';resume='PASS';repeat='PASS';backupChecksum='PASS';restore='PASS';sourceHash=$sourceHash;restoredHash=$restoredHash;checkDb='PASS';result='PASS';temporaryDatabasesRemoved=$false}
}finally{
 if($master.State -eq 'Open'){foreach($name in $owned){if($name -notin @('Awn_InstallValidation_20261030','Awn_BusinessRulesValidation_20261030') -and $name -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Refusing invalid QA cleanup name'};$cmd=Sql $master ('IF DB_ID('+(Quote $name)+') IS NOT NULL BEGIN IF NOT EXISTS(SELECT 1 FROM ['+$name+'].sys.extended_properties WHERE class=0 AND name=N''Awn.QaRunToken'' AND CONVERT(nvarchar(100),value)='+(Quote $runToken)+') THROW 52572,''Refusing to remove a database without this run ownership token.'',1;ALTER DATABASE ['+$name+'] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;DROP DATABASE ['+$name+'];END;');[void]$cmd.ExecuteNonQuery()}}
 $master.Dispose()
}
if($result){$result.temporaryDatabasesRemoved=$true;$result|ConvertTo-Json|Set-Content (Join-Path (Get-AwnReportRoot) 'artifacts/workflow-install-verification.json') -Encoding utf8;$result|ConvertTo-Json}
