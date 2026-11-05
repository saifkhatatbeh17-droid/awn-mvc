. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
$database=[string]$state.Database
if($database -eq 'Awn' -or $database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Refusing to drop any database outside isolated academic QA namespace'}
$connection=New-Object System.Data.SqlClient.SqlConnection('Server=localhost;Database=master;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn academic QA cleanup')
try{
 $connection.Open();$command=$connection.CreateCommand();$command.CommandTimeout=60
 $command.CommandText="IF DB_ID(N'$database') IS NOT NULL BEGIN ALTER DATABASE [$database] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$database]; END;"
 [void]$command.ExecuteNonQuery()
 Write-Output "Removed isolated QA database: $database"
}finally{$connection.Dispose()}
