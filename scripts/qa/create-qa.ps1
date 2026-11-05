param([string]$BackupPath=$env:AWN_QA_BACKUP)
. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$database='Awn_AcademicQA_'+(Get-Date -Format 'yyyyMMdd_HHmmss')+'_'+([guid]::NewGuid().ToString('N').Substring(0,6))
if($database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Invalid QA database name'}
$backup=$BackupPath
if(-not $backup){$prior=Join-Path (Get-AwnReportRoot) 'verifications/account-link-verification.json';if(Test-Path -LiteralPath $prior){$backup=[string](Get-Content -LiteralPath $prior -Raw|ConvertFrom-Json).SqlBackupPath}}
if(-not $backup){throw 'Set AWN_QA_BACKUP to a verified SQL Server backup path; SQL Server validates accessibility during restore.'}
New-Item -ItemType Directory -Path (Join-Path (Get-AwnReportRoot) 'artifacts') -Force|Out-Null
$connection=New-Object System.Data.SqlClient.SqlConnection('Server=localhost;Database=master;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn isolated academic QA setup')
function Quote([string]$value){return "'"+$value.Replace("'","''")+"'"}
try{
 $connection.Open();$ownsName=$false;$command=$connection.CreateCommand();$command.CommandTimeout=180
 $command.CommandText="IF DB_ID(N'$database') IS NOT NULL THROW 52550,'QA name already exists.',1;";[void]$command.ExecuteNonQuery();$ownsName=$true
 $command.CommandText="SELECT CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultDataPath'));";$dataRoot=[IO.Path]::GetFullPath([string]$command.ExecuteScalar()).TrimEnd('\')
 $command.CommandText='RESTORE FILELISTONLY FROM DISK='+ (Quote $backup)+';'
 $reader=$command.ExecuteReader();$files=@();while($reader.Read()){$files+=@{LogicalName=$reader['LogicalName'];Type=$reader['Type']}};$reader.Close()
 $moves=@();$index=0
 foreach($file in $files){$extension=if($file.Type -eq 'L'){'.ldf'}elseif($index -eq 0){'.mdf'}else{'.ndf'};$physical=[IO.Path]::GetFullPath((Join-Path $dataRoot ($database+'_'+$index+$extension)));if(-not $physical.StartsWith($dataRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'QA file escaped SQL data directory'};$moves+='MOVE '+(Quote $file.LogicalName)+' TO '+(Quote $physical);$index++}
 $command.CommandText='RESTORE DATABASE ['+$database+'] FROM DISK='+(Quote $backup)+' WITH '+($moves -join ',')+', RECOVERY, CHECKSUM;'
 [void]$command.ExecuteNonQuery()
 $command.CommandText="USE [$database];DECLARE @organization uniqueidentifier=(SELECT OrganizationId FROM core.Organization WHERE Code=N'AWN');DECLARE @second uniqueidentifier=NEWID();INSERT core.School(SchoolId,OrganizationId,Code,Name,TimeZoneId) VALUES(@second,@organization,N'QA-SECOND',N'Academic QA second school',N'Asia/Amman');SELECT SchoolId FROM core.School WHERE Code=N'AWN';SELECT @second;"
 $reader=$command.ExecuteReader();[void]$reader.Read();$primary=$reader.GetGuid(0);[void]$reader.NextResult();[void]$reader.Read();$second=$reader.GetGuid(0);$reader.Close()
 $state=[ordered]@{Database=$database;PrimarySchoolId=$primary;OtherSchoolId=$second;Backup=$backup;CreatedAt=(Get-Date -Format o)}
 $state|ConvertTo-Json|Set-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Encoding utf8
 $state|ConvertTo-Json
}catch{
 if($ownsName -and $connection.State -eq 'Open'){try{$cleanup=$connection.CreateCommand();$cleanup.CommandText="IF DB_ID(N'$database') IS NOT NULL DROP DATABASE [$database];";[void]$cleanup.ExecuteNonQuery()}catch{Write-Warning "QA cleanup requires attention: $database"}}
 throw
}finally{$connection.Dispose()}
