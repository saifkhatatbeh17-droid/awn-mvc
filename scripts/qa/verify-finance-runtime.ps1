. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
$x=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/finance-sql-fixture.json') -Raw|ConvertFrom-Json
if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Runtime tests require owned QA database'}
$c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
function Cmd([string]$sql,$transaction){
 $cmd=$c.CreateCommand();$cmd.CommandText=$sql;$cmd.Transaction=$transaction;$cmd.CommandTimeout=30
 foreach($key in @('school','payment','charge','maker','checker','checkerGrant','principal','principalGrant')){[void]$cmd.Parameters.AddWithValue('@'+$key,[guid]$x.$key)}
 $cmd.Parameters.Add('@schoolDate',[System.Data.SqlDbType]::Date).Value=[datetime]::ParseExact($x.schoolDate,'yyyy-MM-dd',[Globalization.CultureInfo]::InvariantCulture)
 [void]$cmd.Parameters.AddWithValue('@id',[guid]::NewGuid())
 return $cmd
}
$cases=@(
 @{name='Legacy refund command denied';expected=229;status='approved';body="EXEC finance.ReversePayment @school,@payment,@maker,1,N'QA',N'RUNTIME-QA';"},
 @{name='Direct reversal insert denied';expected=229;status='approved';body="INSERT finance.PaymentReversal(PaymentReversalId,SchoolId,PaymentId,Amount,Reason,ApprovedByUserId)VALUES(@id,@school,@payment,1,N'QA',@checker);"},
 @{name='Pending request cannot post refund';expected=52104;status='pending';body='EXEC finance.PostApprovedRefund @school,@id,@checker,@checkerGrant,@schoolDate;'},
 @{name='Principal cannot post a refund';expected=52103;status='approved';body='EXEC finance.PostApprovedRefund @school,@id,@principal,@principalGrant,@schoolDate;'},
 @{name='Checker must use their administrator grant';expected=52103;status='approved';body='EXEC finance.PostApprovedRefund @school,@id,@checker,@principalGrant,@schoolDate;'},
 @{name='Another account for the same person cannot post refund';expected=52104;status='approved';owner=$true;body='UPDATE security.UserAccount SET PersonId=(SELECT PersonId FROM security.UserAccount WHERE UserId=@maker) WHERE UserId=@checker; EXEC finance.PostApprovedRefund @school,@id,@checker,@checkerGrant,@schoolDate;'},
 @{name='Approved refund executes through ownership chain';expected=0;status='approved';body='EXEC finance.PostApprovedRefund @school,@id,@checker,@checkerGrant,@schoolDate;'},
 @{name='Approved history cannot change';expected=52101;status='approved';owner=$true;body="UPDATE finance.ApprovalRequest SET Reason=N'changed' WHERE ApprovalRequestId=@id;"},
 @{name='Decision requires a non-null note';expected=547;status='pending';owner=$true;body="UPDATE finance.ApprovalRequest SET Status='approved',DecidedByUserId=@checker,DecidedAtUtc=SYSUTCDATETIME(),DecisionNote=NULL WHERE ApprovalRequestId=@id;"}
)
$result=@()
try{
 $c.Open();$cmd=$c.CreateCommand();$cmd.CommandText="CREATE USER [QA_Finance_Runtime_025] WITHOUT LOGIN;ALTER ROLE awn_backend ADD MEMBER [QA_Finance_Runtime_025];";[void]$cmd.ExecuteNonQuery()
 foreach($case in $cases){
  $t=$c.BeginTransaction();$id=[guid]::NewGuid()
  try{
   $setup="INSERT finance.ApprovalRequest(ApprovalRequestId,SchoolId,ChargeId,PaymentId,RequestType,Amount,Reason,RequestedByUserId,Status,DecidedByUserId,DecidedAtUtc,DecisionNote)VALUES(@id,@school,@charge,@payment,'refund',1,N'QA runtime',@maker,@status,CASE WHEN @status='approved' THEN @checker END,CASE WHEN @status='approved' THEN SYSUTCDATETIME() END,CASE WHEN @status='approved' THEN N'QA independent decision' END);"
   $cmd=Cmd $setup $t;$cmd.Parameters['@id'].Value=$id;[void]$cmd.Parameters.AddWithValue('@status',$case.status);[void]$cmd.ExecuteNonQuery()
   $body=if($case.owner){$case.body}else{"EXECUTE AS USER=N'QA_Finance_Runtime_025';BEGIN TRY "+$case.body+" REVERT;END TRY BEGIN CATCH IF XACT_STATE()<>0 ROLLBACK;REVERT;THROW;END CATCH;"}
   $cmd=Cmd $body $t;$cmd.Parameters['@id'].Value=$id;$errorNumber=0
   try{[void]$cmd.ExecuteNonQuery()}catch [System.Data.SqlClient.SqlException]{$errorNumber=$_.Exception.Number}
   if($errorNumber -ne $case.expected){throw ($case.name+': expected '+$case.expected+' actual '+$errorNumber)}
   if($case.expected -eq 0){$cmd=Cmd 'SELECT COUNT(*) FROM finance.PaymentReversal WHERE PaymentReversalId=@id AND ApprovedByUserId=@checker AND Amount=1;' $t;$cmd.Parameters['@id'].Value=$id;if([int]$cmd.ExecuteScalar() -ne 1){throw 'Approved runtime refund missing or misattributed'}}
   $result+=@{name=$case.name;result='PASS';error=$errorNumber}
  }finally{try{$t.Rollback()}catch{};$t.Dispose()}
 }
}finally{$c.Dispose()}
@{database=$state.Database;verifiedAt=(Get-Date -Format o);checks=$result.Count;cases=$result;result='PASS';financialFixtureWritesRolledBack=$true}|ConvertTo-Json -Depth 5|Set-Content (Join-Path (Get-AwnReportRoot) 'artifacts/finance-runtime-sql-result.json') -Encoding utf8
Write-Output ('PASS '+$result.Count+' finance SQL runtime checks.')
