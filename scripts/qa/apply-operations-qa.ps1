. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Only the isolated QA database may be migrated here.'}
$file=Join-Path $root 'database/migrations/023_school_workflow_foundations.sql'
$hash=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
$c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
try{$c.Open();$t=$c.BeginTransaction();try{
 $cmd=$c.CreateCommand();$cmd.Transaction=$t;$cmd.CommandText='SELECT FileHash FROM core.SchemaMigration WHERE Version=23';$old=$cmd.ExecuteScalar()
 if($old -is [byte[]]){if(([BitConverter]::ToString($old).Replace('-','')) -ne $hash){throw 'Immutable workflow migration hash mismatch'}}else{
 foreach($batch in [regex]::Split([IO.File]::ReadAllText($file),'(?im)^\s*GO\s*\r?$')){if($batch.Trim()){$cmd=$c.CreateCommand();$cmd.Transaction=$t;$cmd.CommandTimeout=120;$cmd.CommandText=$batch;[void]$cmd.ExecuteNonQuery()}}
 $cmd=$c.CreateCommand();$cmd.Transaction=$t;$cmd.CommandText="INSERT core.SchemaMigration(Version,FileName,FileHash,ApplicationMode) VALUES(23,N'023_school_workflow_foundations.sql',CONVERT(binary(32),@hash,2),'executed');";[void]$cmd.Parameters.AddWithValue('@hash',$hash);[void]$cmd.ExecuteNonQuery()
 };$t.Commit();Write-Output 'PASS isolated workflow migration 023'
}catch{try{$t.Rollback()}catch{};throw}finally{$t.Dispose()}}finally{$c.Dispose()}
