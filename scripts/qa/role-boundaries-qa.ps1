param([switch]$HoldForVisual,[ValidateRange(1,60)][int]$VisualMinutes=30,[ValidateSet(5067,5077)][int]$Port=5067)
. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
if(-not $env:AWN_ADMIN_CREDENTIAL_FILE -or -not(Test-Path -LiteralPath $env:AWN_ADMIN_CREDENTIAL_FILE)){throw 'Set the private AWN_ADMIN_CREDENTIAL_FILE path.'}
if(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue){throw "The isolated QA port $Port is already in use."}
$qaUrl="http://localhost:$Port"
$names=@('ASPNETCORE_ENVIRONMENT','Frontend__DemoMode','AcademicQA__Enabled','ConnectionStrings__Awn','AWN_ROLE_QA_URL','AWN_ACADEMIC_QA_URL','AWN_AUTH_TEST_URL','Storage__Root','Storage__Namespace','AccountProvisioning__InitialPassword','AWN_PROJECT_ROOT','AWN_RUN_OPERATIONAL_WRITES')
$names+=@('AWN_QA_PORT')
$saved=@{};foreach($name in $names){$saved[$name]=[Environment]::GetEnvironmentVariable($name,'Process')}
$created=$false;$process=$null;$result=$null
Push-Location $root
function Start-OwnedHost([string]$stage){
 if($script:process -and -not $script:process.HasExited){Stop-Process -Id $script:process.Id;$script:process.WaitForExit(10000)|Out-Null}
 $dll=Join-Path (Get-AwnReportRoot) 'artifacts/role-separation/awn-mvc.dll';$content=Join-Path $root 'awn-mvc'
 $arguments=@(('"'+$dll+'"'),'--contentRoot',('"'+$content+'"'),'--urls',$qaUrl)
 $script:process=Start-Process -FilePath (Get-Command dotnet).Source -ArgumentList $arguments -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path (Get-AwnReportRoot) ('artifacts/role-qa-'+$stage+'.log')) -RedirectStandardError (Join-Path (Get-AwnReportRoot) ('artifacts/role-qa-'+$stage+'-error.log'))
 for($i=0;$i -lt 120;$i++){
  if($script:process.HasExited){throw 'Owned QA host exited'}
  try{if((Invoke-WebRequest ($qaUrl+'/index.html') -UseBasicParsing -TimeoutSec 1).StatusCode -eq 200){return}}catch{}
  Start-Sleep -Milliseconds 250
 };throw 'Owned QA host did not become ready'
}
try{
 & (Join-Path $PSScriptRoot 'create-qa.ps1');$created=$true
 $state=Get-Content (Get-AwnReportPath 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
 if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Invalid QA database'}
 & (Join-Path $root 'scripts/database/migrate.ps1') -Database $state.Database
 $migrationCount=@(Get-ChildItem -LiteralPath (Join-Path $root 'database/migrations') -File -Filter '*.sql').Count
 $seed=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
 try{$seed.Open();$cmd=$seed.CreateCommand();$cmd.CommandText="DECLARE @p uniqueidentifier=NEWID(),@u uniqueidentifier=NEWID();INSERT people.Person(PersonId,GivenName,FamilyName)VALUES(@p,N'Platform',N'QA');INSERT security.UserAccount(UserId,PersonId,Username,NormalizedUsername,CredentialHash,CredentialScheme,Status)SELECT @u,@p,N'role.qa.platformowner',N'ROLE.QA.PLATFORMOWNER',CredentialHash,CredentialScheme,'active' FROM security.UserAccount WHERE Username=N'awn.admin';INSERT security.UserRole(UserId,RoleId)SELECT @u,RoleId FROM security.Role WHERE Code='platform_owner';";[void]$cmd.ExecuteNonQuery()}finally{$seed.Dispose()}
 & dotnet build awn-mvc/awn-mvc.csproj -c Release -o (Get-AwnReportPath 'artifacts/role-separation') --no-restore
 if($LASTEXITCODE -ne 0){throw 'Role QA build failed'}
 $env:ASPNETCORE_ENVIRONMENT='Development';$env:Frontend__DemoMode='false';$env:AcademicQA__Enabled='true'
 $env:ConnectionStrings__Awn="Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn role boundary QA"
 $env:AWN_QA_PORT=[string]$Port;$env:AWN_ROLE_QA_URL=$qaUrl;$env:AWN_ACADEMIC_QA_URL=$env:AWN_ROLE_QA_URL;$env:AWN_AUTH_TEST_URL=$env:AWN_ROLE_QA_URL
 $env:Storage__Root=Join-Path (Get-AwnReportRoot) 'artifacts/qa-private-files';$env:Storage__Namespace=$state.Database
 if(-not $env:AccountProvisioning__InitialPassword){$env:AccountProvisioning__InitialPassword=(Select-String -LiteralPath $env:AWN_ADMIN_CREDENTIAL_FILE -Pattern '^Password: (.+)$').Matches[0].Groups[1].Value.Trim()}
 foreach($stage in @('api','ui','school-flow','assessment','assessment-ui','learning','learning-ui','grading','grading-ui','finance','login-redirects')){
  Start-OwnedHost $stage
  & node ('tests/roles/verify-'+$stage+'.cjs');if($LASTEXITCODE -ne 0){throw ('Role '+$stage+' verification failed')}
  if($stage -eq 'assessment-ui'){& (Join-Path $PSScriptRoot 'verify-assessment-runtime.ps1')}
  if($stage -eq 'learning-ui'){& (Join-Path $PSScriptRoot 'verify-learning-runtime.ps1')}
  if($stage -eq 'finance'){& (Join-Path $PSScriptRoot 'verify-finance-runtime.ps1')}
 }
 $codexHttp = Join-Path $root 'tests/operations/verify-operational-http.cjs'
 if(-not(Test-Path -LiteralPath $codexHttp)){throw 'Operational HTTP acceptance suite is missing'}
 Start-OwnedHost 'operational-http'
 $env:AWN_PROJECT_ROOT = $root
 $env:AWN_RUN_OPERATIONAL_WRITES = '1'
 & node $codexHttp
 if($LASTEXITCODE -ne 0){throw 'Operational HTTP verification failed'}

 if($HoldForVisual){
  $hold=Join-Path (Get-AwnReportRoot) 'artifacts/learning-visual-hold.flag';[IO.File]::WriteAllText($hold,$state.Database);Write-Output "QA ready for visual inspection at $qaUrl";$until=[DateTime]::UtcNow.AddMinutes($VisualMinutes)
  while((Test-Path -LiteralPath $hold) -and [DateTime]::UtcNow -lt $until){Start-Sleep -Seconds 3}
  if(Test-Path -LiteralPath $hold){Remove-Item -LiteralPath $hold;throw 'Visual inspection hold expired'}
 }
 $c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
 try{$c.Open();$cmd=$c.CreateCommand();$cmd.CommandText='DBCC CHECKDB WITH NO_INFOMSGS,ALL_ERRORMSGS;';$r=$cmd.ExecuteReader();if($r.HasRows){throw 'QA CHECKDB failed'};$r.Close();$cmd.CommandText='SELECT (SELECT COUNT(*) FROM sys.foreign_keys WHERE is_disabled=1 OR is_not_trusted=1)+(SELECT COUNT(*) FROM sys.check_constraints WHERE is_disabled=1 OR is_not_trusted=1);';if([int]$cmd.ExecuteScalar() -ne 0){throw 'Untrusted QA constraints'}}finally{$c.Dispose()}
 $api=Get-Content (Get-AwnReportPath 'artifacts/role-boundaries-api-result.json') -Raw|ConvertFrom-Json;$ui=Get-Content (Get-AwnReportPath 'artifacts/role-boundaries-ui-result.json') -Raw|ConvertFrom-Json;$flow=Get-Content (Get-AwnReportPath 'artifacts/role-school-flow-result.json') -Raw|ConvertFrom-Json
 $login=Get-Content (Get-AwnReportPath 'artifacts/login-redirects-verification.json') -Raw|ConvertFrom-Json
 $fin=Get-Content (Get-AwnReportPath 'artifacts/finance-api-result.json') -Raw|ConvertFrom-Json
 $runtime=Get-Content (Get-AwnReportPath 'artifacts/finance-runtime-sql-result.json') -Raw|ConvertFrom-Json
 $assess=Get-Content (Get-AwnReportPath 'artifacts/assessment-api-result.json') -Raw|ConvertFrom-Json
 $assessUi=Get-Content (Get-AwnReportPath 'artifacts/assessment-ui-result.json') -Raw|ConvertFrom-Json
 $assessmentSql=Get-Content (Get-AwnReportPath 'artifacts/assessment-runtime-sql-result.json') -Raw|ConvertFrom-Json
 $learning=Get-Content (Get-AwnReportPath 'artifacts/learning-api-result.json') -Raw|ConvertFrom-Json
 $learningUi=Get-Content (Get-AwnReportPath 'artifacts/learning-ui-result.json') -Raw|ConvertFrom-Json
 $learningSql=Get-Content (Get-AwnReportPath 'artifacts/learning-runtime-sql-result.json') -Raw|ConvertFrom-Json
 $grading=Get-Content (Get-AwnReportPath 'artifacts/grading-api-result.json') -Raw|ConvertFrom-Json
 $gradingUi=Get-Content (Get-AwnReportPath 'artifacts/grading-ui-result.json') -Raw|ConvertFrom-Json
 $result=[ordered]@{gradingUiChecks=$gradingUi.checks;gradingChecks=$grading.checks;learningUiChecks=$learningUi.checks;learningSqlChecks=$learningSql.checks;learningChecks=$learning.checks;assessmentSqlChecks=$assessmentSql.checks;assessmentUiChecks=$assessUi.checks;assessmentChecks=$assess.checks;financeSqlChecks=$runtime.checks;financeChecks=$fin.checks;verifiedAt=(Get-Date -Format o);database=$state.Database;migrations=$migrationCount;apiChecks=$api.checks;uiChecks=$ui.checks;integrationChecks=$flow.checks;loginFormChecks=$login.checks;checkDb='PASS';constraintTrust='PASS';result='PASS';qaDatabaseRemoved=$false}
}finally{
 if($process -and -not $process.HasExited){Stop-Process -Id $process.Id;$process.WaitForExit(10000)|Out-Null}
 if($created){$now=Get-Content (Get-AwnReportPath 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json;if($now.Database -ne $state.Database){throw 'QA cleanup context changed; refusing deletion'};& (Join-Path $PSScriptRoot 'drop-qa.ps1');if($result){$result.qaDatabaseRemoved=$true}}
 foreach($name in $names){[Environment]::SetEnvironmentVariable($name,$saved[$name],'Process')}
 Pop-Location
}
if($result){$result|ConvertTo-Json|Set-Content (Join-Path (Get-AwnReportRoot) 'artifacts/role-boundaries-final-qa.json') -Encoding utf8;$result|ConvertTo-Json}
