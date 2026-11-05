. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
if(-not $env:AWN_ADMIN_CREDENTIAL_FILE -or -not(Test-Path -LiteralPath $env:AWN_ADMIN_CREDENTIAL_FILE)){throw 'Set AWN_ADMIN_CREDENTIAL_FILE to the private local admin setup file.'}
if(Get-NetTCPConnection -LocalPort 5067 -State Listen -ErrorAction SilentlyContinue){throw 'Port 5067 is in use. Stop the previous isolated QA host first.'}
$names=@('ASPNETCORE_ENVIRONMENT','Frontend__DemoMode','AcademicQA__Enabled','ConnectionStrings__Awn','AWN_ACADEMIC_QA_URL','Storage__Root','Storage__Namespace')
$saved=@{};foreach($name in $names){$saved[$name]=[Environment]::GetEnvironmentVariable($name,'Process')}
$created=$false;$process=$null;$result=$null
Push-Location $taskRoot
try{
 & (Join-Path $PSScriptRoot 'create-qa.ps1');$created=$true
 $state=Get-Content (Get-AwnReportPath 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
 if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Invalid isolated database context'}
 & (Join-Path $PSScriptRoot 'apply-operations-qa.ps1')
 & dotnet build 'awn-mvc/awn-mvc.csproj' -c Release -o (Get-AwnReportPath 'artifacts/operations-validation') --nologo
 if($LASTEXITCODE -ne 0){throw 'Academic QA build failed'}
 $env:ASPNETCORE_ENVIRONMENT='Development';$env:Frontend__DemoMode='false';$env:AcademicQA__Enabled='true'
 $env:ConnectionStrings__Awn="Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn isolated academic QA"
 $env:Storage__Root=Join-Path (Get-AwnReportRoot) 'artifacts/qa-private-files';$env:Storage__Namespace=$state.Database
 $env:AWN_ACADEMIC_QA_URL='http://localhost:5067'
 $dll=Join-Path (Get-AwnReportRoot) 'artifacts/operations-validation/awn-mvc.dll';$project=Join-Path $taskRoot 'awn-mvc'
 $arguments=@(('"'+$dll+'"'),'--contentRoot',('"'+$project+'"'),'--urls',$env:AWN_ACADEMIC_QA_URL)
 $process=Start-Process -FilePath (Get-Command dotnet).Source -ArgumentList $arguments -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-server.log') -RedirectStandardError (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-server-error.log')
 $ready=$false
 for($i=0;$i -lt 120;$i++){
  if($process.HasExited){throw 'QA host exited; inspect artifacts/academic-qa-server-error.log'}
  try{$r=Invoke-WebRequest ($env:AWN_ACADEMIC_QA_URL+'/index.html') -UseBasicParsing -TimeoutSec 1;if($r.StatusCode -eq 200){$ready=$true;break}}catch{}
  Start-Sleep -Milliseconds 250
 }
 if(-not $ready){throw 'QA host did not become ready'}
 & node 'tests/academic/verify-api.cjs';if($LASTEXITCODE -ne 0){throw 'Academic API checks failed'}
 & node 'tests/academic/verify-ui.cjs';if($LASTEXITCODE -ne 0){throw 'Academic frontend checks failed'}
 & node 'tests/people/verify-api.cjs';if($LASTEXITCODE -ne 0){throw 'People API checks failed'}
 & node 'tests/people/verify-ui.cjs';if($LASTEXITCODE -ne 0){throw 'People UI checks failed'}
 & node 'tests/enrollments/verify-api.cjs';if($LASTEXITCODE -ne 0){throw 'Enrollment API checks failed'}
 & node 'tests/enrollments/verify-ui.cjs';if($LASTEXITCODE -ne 0){throw 'Enrollment UI checks failed'}

 # Restart only the owned QA host between suites; preserve the production login limiter unchanged.
 Stop-Process -Id $process.Id;$process.WaitForExit(10000)|Out-Null
 $process=Start-Process -FilePath (Get-Command dotnet).Source -ArgumentList $arguments -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path (Get-AwnReportRoot) 'artifacts/links-qa-server.log') -RedirectStandardError (Join-Path (Get-AwnReportRoot) 'artifacts/links-qa-server-error.log')
 $ready=$false
 for($i=0;$i -lt 120;$i++){
  if($process.HasExited){throw 'Links QA host exited'}
  try{$r=Invoke-WebRequest ($env:AWN_ACADEMIC_QA_URL+'/index.html') -UseBasicParsing -TimeoutSec 1;if($r.StatusCode -eq 200){$ready=$true;break}}catch{}
  Start-Sleep -Milliseconds 250
 }
 if(-not $ready){throw 'Links QA host not ready'}
 & node 'tests/links/verify-api.cjs';if($LASTEXITCODE -ne 0){throw 'School links API checks failed'}
 & node 'tests/links/verify-ui.cjs';if($LASTEXITCODE -ne 0){throw 'School links UI checks failed'}

 # Start a fresh owned QA host; retain the application's login limiter unchanged.
 Stop-Process -Id $process.Id;$process.WaitForExit(10000)|Out-Null
 $process=Start-Process -FilePath (Get-Command dotnet).Source -ArgumentList $arguments -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path (Get-AwnReportRoot) 'artifacts/timetable-qa-server.log') -RedirectStandardError (Join-Path (Get-AwnReportRoot) 'artifacts/timetable-qa-server-error.log')
 $ready=$false
 for($i=0;$i -lt 120;$i++){
  if($process.HasExited){throw 'Timetable QA host exited'}
  try{$r=Invoke-WebRequest ($env:AWN_ACADEMIC_QA_URL+'/index.html') -UseBasicParsing -TimeoutSec 1;if($r.StatusCode -eq 200){$ready=$true;break}}catch{}
  Start-Sleep -Milliseconds 250
 }
 if(-not $ready){throw 'Timetable QA host not ready'}
 & node 'tests/timetable/verify-api.cjs';if($LASTEXITCODE -ne 0){throw 'Timetable API checks failed'}
 & node 'tests/timetable/verify-ui.cjs';if($LASTEXITCODE -ne 0){throw 'Timetable UI checks failed'}
 Stop-Process -Id $process.Id;$process.WaitForExit(10000)|Out-Null
 $process=Start-Process -FilePath (Get-Command dotnet).Source -ArgumentList $arguments -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path (Get-AwnReportRoot) 'artifacts/dashboard-qa-server.log') -RedirectStandardError (Join-Path (Get-AwnReportRoot) 'artifacts/dashboard-qa-server-error.log')
 $ready=$false
 for($i=0;$i -lt 120;$i++){
  if($process.HasExited){throw 'Dashboard QA host exited'}
  try{$r=Invoke-WebRequest ($env:AWN_ACADEMIC_QA_URL+'/index.html') -UseBasicParsing -TimeoutSec 1;if($r.StatusCode -eq 200){$ready=$true;break}}catch{}
  Start-Sleep -Milliseconds 250
 }
 if(-not $ready){throw 'Dashboard QA host not ready'}
 & node 'tests/dashboard/verify-ui.cjs';if($LASTEXITCODE -ne 0){throw 'Role dashboard checks failed'}
 Stop-Process -Id $process.Id;$process.WaitForExit(10000)|Out-Null
 $process=Start-Process -FilePath (Get-Command dotnet).Source -ArgumentList $arguments -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path (Get-AwnReportRoot) 'artifacts/dashboard-qa-server.log') -RedirectStandardError (Join-Path (Get-AwnReportRoot) 'artifacts/dashboard-qa-server-error.log')
 $ready=$false
 for($i=0;$i -lt 120;$i++){
  if($process.HasExited){throw 'Dashboard QA host exited'}
  try{$r=Invoke-WebRequest ($env:AWN_ACADEMIC_QA_URL+'/index.html') -UseBasicParsing -TimeoutSec 1;if($r.StatusCode -eq 200){$ready=$true;break}}catch{}
  Start-Sleep -Milliseconds 250
 }
 if(-not $ready){throw 'Dashboard QA host not ready'}
 & node 'tests/operations/verify-api.cjs';if($LASTEXITCODE -ne 0){throw 'Workflow API checks failed'}
 & node 'tests/operations/verify-ui.cjs';if($LASTEXITCODE -ne 0){throw 'Workflow UI checks failed'}
 & (Join-Path $PSScriptRoot 'verify-private-storage.ps1')
 $connection=New-Object System.Data.SqlClient.SqlConnection($env:ConnectionStrings__Awn)
 try{
  $connection.Open();$command=$connection.CreateCommand();$command.CommandTimeout=120
  $command.CommandText='DBCC CHECKDB WITH NO_INFOMSGS,ALL_ERRORMSGS;'
  $table=New-Object Data.DataTable;$reader=$command.ExecuteReader();$table.Load($reader)
  if($table.Rows.Count -gt 0){throw 'QA database consistency errors'}
  $command.CommandText='SELECT (SELECT COUNT(*) FROM sys.foreign_keys WHERE is_disabled=1 OR is_not_trusted=1)+(SELECT COUNT(*) FROM sys.check_constraints WHERE is_disabled=1 OR is_not_trusted=1);'
  if([int]$command.ExecuteScalar() -ne 0){throw 'QA constraints are disabled or untrusted'}
 }finally{$connection.Dispose()}
 $api=Get-Content (Get-AwnReportPath 'artifacts/academic-api-qa-result.json') -Raw|ConvertFrom-Json
 $ui=Get-Content (Get-AwnReportPath 'artifacts/academic-ui-qa-result.json') -Raw|ConvertFrom-Json
 $peopleApi=Get-Content (Get-AwnReportPath 'artifacts/people-api-qa-result.json') -Raw|ConvertFrom-Json
 $peopleUi=Get-Content (Get-AwnReportPath 'artifacts/people-ui-qa-result.json') -Raw|ConvertFrom-Json
 $enrollmentApi=Get-Content (Get-AwnReportPath 'artifacts/enrollment-api-qa-result.json') -Raw|ConvertFrom-Json
 $enrollmentUi=Get-Content (Get-AwnReportPath 'artifacts/enrollment-ui-qa-result.json') -Raw|ConvertFrom-Json
 $linksApi=Get-Content (Get-AwnReportPath 'artifacts/links-api-qa-result.json') -Raw|ConvertFrom-Json
 $linksUi=Get-Content (Get-AwnReportPath 'artifacts/links-ui-qa-result.json') -Raw|ConvertFrom-Json
 $timetableApi=Get-Content (Get-AwnReportPath 'artifacts/timetable-api-qa-result.json') -Raw|ConvertFrom-Json
 $timetableUi=Get-Content (Get-AwnReportPath 'artifacts/timetable-ui-qa-result.json') -Raw|ConvertFrom-Json
 $dashboard=Get-Content (Get-AwnReportPath 'artifacts/dashboard-ui-qa-result.json') -Raw|ConvertFrom-Json
 $ops=Get-Content (Get-AwnReportPath 'artifacts/operations-api-qa-result.json') -Raw|ConvertFrom-Json
 $opsUi=Get-Content (Get-AwnReportPath 'artifacts/operations-ui-qa-result.json') -Raw|ConvertFrom-Json
 $storage=Get-Content (Get-AwnReportPath 'artifacts/private-storage-verification.json') -Raw|ConvertFrom-Json
 $result=[ordered]@{PrivateStorageFiles=$storage.files;PrivateStorageRestore=$storage.result;OperationsUiChecks=$opsUi.checks;OperationsApiChecks=$ops.cases;DashboardUiChecks=$dashboard.checks;TimetableApiChecks=$timetableApi.cases;TimetableUiChecks=$timetableUi.checks;LinksApiChecks=$linksApi.cases;LinksUiChecks=$linksUi.checks;EnrollmentApiChecks=$enrollmentApi.cases;EnrollmentUiChecks=$enrollmentUi.checks;PeopleApiChecks=$peopleApi.cases;PeopleUiChecks=$peopleUi.checks;VerifiedAt=(Get-Date -Format o);Database=$state.Database;ApiChecks=$api.cases;UiChecks=$ui.checks;CheckDb='PASS';ConstraintTrust='PASS';Result='PASS';QaDatabaseRemoved=$false}
}finally{
 if($process -and -not $process.HasExited){Stop-Process -Id $process.Id -ErrorAction SilentlyContinue;$process.WaitForExit(10000)|Out-Null}
 if($created){& (Join-Path $PSScriptRoot 'drop-qa.ps1');if($result){$result.QaDatabaseRemoved=$true}}
 if($state -and $state.Database -match '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){
  foreach($folder in @('qa-private-files','qa-private-files-copy')){
   $base=[IO.Path]::GetFullPath((Join-Path (Get-AwnReportRoot) ('artifacts/'+$folder))).TrimEnd('\');$target=[IO.Path]::GetFullPath((Join-Path $base $state.Database))
   if(-not $target.StartsWith($base+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'QA file cleanup escaped its owned artifact directory'}
   if(Test-Path -LiteralPath $target){Remove-Item -LiteralPath $target -Recurse -Force}
  }
  if($result){$result|Add-Member -NotePropertyName PrivateTestFilesRemoved -NotePropertyValue $true}
 }
 foreach($name in $names){[Environment]::SetEnvironmentVariable($name,$saved[$name],'Process')}
 Pop-Location
}
if($result){$result|ConvertTo-Json|Set-Content (Join-Path (Get-AwnReportRoot) 'artifacts/operations-final-qa.json') -Encoding utf8;$result|ConvertTo-Json}
