. (Join-Path $PSScriptRoot '../output-paths.ps1')
. (Join-Path $PSScriptRoot '../database/legacy-migration-hashes.ps1')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$migrationFiles=@(Get-ChildItem (Join-Path $root 'database/migrations') -File -Filter '*.sql' | Sort-Object Name)
$migrationCount=$migrationFiles.Count
if($migrationCount -eq 0){throw 'No source migrations found.'}
$token=[guid]::NewGuid().ToString('N')
$restore='Awn_AcademicQA_'+(Get-Date -Format 'yyyyMMdd_HHmmss')+'_'+$token.Substring(0,6)
$created=$false
function Connect($db){$c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$db;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn release verification");$c.Open();return $c}
function Command($c,$sql){$cmd=$c.CreateCommand();$cmd.CommandText=$sql;$cmd.CommandTimeout=180;return $cmd}
function Literal($s){return "N'"+$s.Replace("'","''")+"'"}
function Json($c,$sql){$cmd=Command $c $sql;$r=$cmd.ExecuteReader();$s='';while($r.Read()){$s+=$r.GetString(0)};$r.Close();return $s}
function Hash($s){$h=[Security.Cryptography.SHA256]::Create();try{return [BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($s))).Replace('-','')}finally{$h.Dispose()}}
function Inventory($c){
 $tables=Json $c "SELECT SCHEMA_NAME(t.schema_id) AS [schema],t.name,JSON_QUERY((SELECT c.name FROM sys.indexes i JOIN sys.index_columns ic ON ic.object_id=i.object_id AND ic.index_id=i.index_id JOIN sys.columns c ON c.object_id=ic.object_id AND c.column_id=ic.column_id WHERE i.object_id=t.object_id AND i.is_primary_key=1 ORDER BY ic.key_ordinal FOR JSON PATH)) AS keys FROM sys.tables t WHERE t.is_ms_shipped=0 ORDER BY [schema],t.name FOR JSON PATH;"
 $items=@();foreach($t in ($tables|ConvertFrom-Json)){
  $name='['+$t.schema.Replace(']',']]')+'].['+$t.name.Replace(']',']]')+']'
  if(-not $t.keys.Count){throw "A user table has no primary key: $name"}
  $order=($t.keys|ForEach-Object {'['+$_.name.Replace(']',']]')+']'}) -join ','
  $data=Json $c ('SELECT * FROM '+$name+' ORDER BY '+$order+' FOR JSON PATH,INCLUDE_NULL_VALUES;')
  $cmd=Command $c ('SELECT COUNT_BIG(*) FROM '+$name+';');$count=[long]$cmd.ExecuteScalar()
  $items+=[ordered]@{table=$t.schema+'.'+$t.name;rows=$count;sha256=(Hash $data)}
 };return $items
}
$master=Connect 'master';$source=$null;$copy=$null
try{
 $source=Connect 'Awn'
 $cmd=Command $source 'SELECT COUNT(*) FROM core.SchemaMigration;';if([int]$cmd.ExecuteScalar() -ne $migrationCount){throw 'Real Awn migration count differs from current source.'}
 foreach($f in $migrationFiles){
  $cmd=Command $source 'SELECT CONVERT(varchar(64),FileHash,2) FROM core.SchemaMigration WHERE Version=@v;';[void]$cmd.Parameters.AddWithValue('@v',[int]$f.Name.Substring(0,3));$recorded=[string]$cmd.ExecuteScalar();if($recorded -ne (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash -and -not (Test-AwnLegacyLineEndingHash $f.Name $recorded ([IO.File]::ReadAllBytes($f.FullName)))){throw ('Migration history differs: '+$f.Name)}
 }
 $cmd=Command $source 'DBCC CHECKDB WITH NO_INFOMSGS,ALL_ERRORMSGS;';$r=$cmd.ExecuteReader();if($r.HasRows){throw 'Awn CHECKDB failed'};$r.Close()
 $cmd=Command $source 'SELECT (SELECT COUNT(*) FROM sys.foreign_keys WHERE is_disabled=1 OR is_not_trusted=1)+(SELECT COUNT(*) FROM sys.check_constraints WHERE is_disabled=1 OR is_not_trusted=1);';if([int]$cmd.ExecuteScalar() -ne 0){throw 'Awn has disabled or untrusted constraints'}
 $metadata=Json $source ([IO.File]::ReadAllText((Join-Path $root 'database/scripts/validation/EXPORT-ERD-METADATA.sql')))
 [IO.File]::WriteAllText((Join-Path $root 'database/catalog/erd-metadata.json'),$metadata,[Text.UTF8Encoding]::new($false))
 $before=Inventory $source
 $cmd=Command $master "SELECT CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultBackupPath'));";$backupRoot=[string]$cmd.ExecuteScalar()
 $backup=Join-Path $backupRoot ('Awn-workflows-'+$migrationCount+'-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+$token.Substring(0,6)+'.bak')
 $cmd=Command $master ('BACKUP DATABASE [Awn] TO DISK='+(Literal $backup)+' WITH COPY_ONLY,CHECKSUM;RESTORE VERIFYONLY FROM DISK='+(Literal $backup)+' WITH CHECKSUM;');[void]$cmd.ExecuteNonQuery()
 $cmd=Command $master ('SELECT DB_ID('+(Literal $restore)+');');if($cmd.ExecuteScalar() -isnot [DBNull]){throw 'Restore target already exists'}
 $cmd=Command $master "SELECT CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultDataPath'));";$dataRoot=[IO.Path]::GetFullPath([string]$cmd.ExecuteScalar()).TrimEnd('\')
 $cmd=Command $master ('RESTORE FILELISTONLY FROM DISK='+(Literal $backup));$r=$cmd.ExecuteReader();$files=@();while($r.Read()){$files+=@{name=$r['LogicalName'];type=$r['Type']}};$r.Close();$moves=@();$i=0
 foreach($f in $files){$ext=if($f.type -eq 'L'){'.ldf'}elseif($i -eq 0){'.mdf'}else{'.ndf'};$p=[IO.Path]::GetFullPath((Join-Path $dataRoot ($restore+'_'+$i+$ext)));if(-not $p.StartsWith($dataRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Unsafe restore path'};$moves+='MOVE '+(Literal $f.name)+' TO '+(Literal $p);$i++}
 $cmd=Command $master ('RESTORE DATABASE ['+$restore+'] FROM DISK='+(Literal $backup)+' WITH '+($moves -join ',')+',CHECKSUM,RECOVERY;');[void]$cmd.ExecuteNonQuery();$created=$true
 $copy=Connect $restore;$cmd=Command $copy ('EXEC sys.sp_addextendedproperty @name=N''Awn.QaRunToken'',@value='+(Literal $token)+';');[void]$cmd.ExecuteNonQuery()
 $cmd=Command $copy 'DBCC CHECKDB WITH NO_INFOMSGS,ALL_ERRORMSGS;';$r=$cmd.ExecuteReader();if($r.HasRows){throw 'Restored CHECKDB failed'};$r.Close()
 $after=Inventory $copy
 if((Hash ($before|ConvertTo-Json -Depth 6 -Compress)) -ne (Hash ($after|ConvertTo-Json -Depth 6 -Compress))){throw 'Source and backup table row counts/hashes differ'}
 if((Hash $metadata) -ne (Hash (Json $copy ([IO.File]::ReadAllText((Join-Path $root 'database/scripts/validation/EXPORT-ERD-METADATA.sql')))))){throw 'Restored catalog differs'}
 $report=[ordered]@{verifiedAt=(Get-Date -Format o);database='localhost/Awn';migrations=$migrationCount;migrationHashes='PASS';checkDb='PASS';constraintTrust='PASS';backup=$backup;backupChecksum='PASS';restore='PASS';allTableDataHashes='PASS';tables=$before;restoredCatalog='PASS';result='PASS';temporaryDatabaseRemoved=$false}
}finally{
 if($copy){$copy.Dispose()};if($source){$source.Dispose()}
 if($created){if($restore -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Refusing invalid cleanup'};$cmd=Command $master ('IF NOT EXISTS(SELECT 1 FROM ['+$restore+'].sys.extended_properties WHERE class=0 AND name=N''Awn.QaRunToken'' AND CONVERT(nvarchar(100),value)='+(Literal $token)+') THROW 52573,''Restore ownership token missing.'',1;ALTER DATABASE ['+$restore+'] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;DROP DATABASE ['+$restore+'];');[void]$cmd.ExecuteNonQuery();if($report){$report.temporaryDatabaseRemoved=$true}}
 $master.Dispose()
}
[void](New-Item -ItemType Directory -Force (Join-Path (Get-AwnReportRoot) 'artifacts'))
$report|ConvertTo-Json -Depth 6|Set-Content (Join-Path (Get-AwnReportRoot) 'artifacts/live-workflows-release.json') -Encoding utf8
[pscustomobject]$report|Select-Object verifiedAt,database,migrations,checkDb,constraintTrust,backup,restore,allTableDataHashes,result,temporaryDatabaseRemoved|ConvertTo-Json
