. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
$x=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/learning-api-fixture.json') -Raw|ConvertFrom-Json
if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Owned QA database required'}
$c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
$cases=@(
 @{name='Published assignment content frozen';expected=52701;body="UPDATE learning.Assignment SET Title=N'tamper' WHERE AssignmentId=@assignment;"},
 @{name='Published assignment materials frozen';expected=52702;body='DELETE learning.AssignmentFile WHERE AssignmentId=@assignment;'},
 @{name='Submission answer history append only';expected=52703;body="UPDATE learning.SubmissionRevision SET TextAnswer=N'tamper' WHERE SubmissionRevisionId=@revision;"},
 @{name='Linked submission history cannot be deleted';expected=547;body='DELETE learning.SubmissionRevision WHERE SubmissionRevisionId=@revision;'},
 @{name='Announced score frozen';expected=52704;body='UPDATE learning.SubmissionReview SET Score=0 WHERE SubmissionRevisionId=@revision;'},
 @{name='Announced feedback frozen';expected=52704;body="UPDATE learning.SubmissionReview SET Feedback=N'tamper' WHERE SubmissionRevisionId=@revision;"},
 @{name='Publication cannot be reversed';expected=52704;body='UPDATE learning.SubmissionReview SET ReleasedAtUtc=NULL WHERE SubmissionRevisionId=@revision;'},
 @{name='Submission files preserved';expected=52706;body='DELETE learning.SubmissionRevisionFile WHERE SubmissionRevisionId=@revision;'},
 @{name='Published resource content frozen';expected=52707;body="UPDATE learning.Resource SET Description=N'tamper' WHERE ResourceId=@resource;"},
 @{name='Published resource materials frozen';expected=52708;body='DELETE learning.ResourceFile WHERE ResourceId=@resource;'},
 @{name='Graded submission cannot be reopened';expected=52710;body="UPDATE learning.Submission SET Status='draft' WHERE SubmissionId=@submission;"},
 @{name='Revision number cannot be reset';expected=52710;body='UPDATE learning.Submission SET CurrentRevisionNo=1 WHERE SubmissionId=@submission;'},
 @{name='Runtime cannot erase review history';expected=229;runtime=$true;body='DELETE learning.SubmissionReview WHERE SubmissionRevisionId=@revision;'}
)
$result=@()
try{
 $c.Open();$cmd=$c.CreateCommand();$cmd.CommandText='CREATE USER QA_Learning_Runtime_027 WITHOUT LOGIN;ALTER ROLE awn_backend ADD MEMBER QA_Learning_Runtime_027;';[void]$cmd.ExecuteNonQuery()
 foreach($case in $cases){$t=$c.BeginTransaction();try{
  $body=if($case.runtime){"EXECUTE AS USER=N'QA_Learning_Runtime_027';BEGIN TRY "+$case.body+" REVERT;END TRY BEGIN CATCH IF XACT_STATE()<>0 ROLLBACK;REVERT;THROW;END CATCH;"}else{$case.body}
  $cmd=$c.CreateCommand();$cmd.Transaction=$t;$cmd.CommandText=$body
  foreach($pair in @(@('assignment',$x.id),@('submission',$x.submission),@('revision',$x.revisionId),@('resource',$x.resource))){[void]$cmd.Parameters.AddWithValue('@'+$pair[0],[guid]$pair[1])}
  $number=0;try{[void]$cmd.ExecuteNonQuery()}catch [System.Data.SqlClient.SqlException]{$number=$_.Exception.Number}
  if($number -ne $case.expected){throw ($case.name+': expected '+$case.expected+' actual '+$number)}
  $result+=@{name=$case.name;result='PASS';error=$number}
 }finally{try{$t.Rollback()}catch{};$t.Dispose()}}
}finally{$c.Dispose()}
@{database=$state.Database;verifiedAt=(Get-Date -Format o);checks=$result.Count;cases=$result;result='PASS';fixtureWritesRolledBack=$true}|ConvertTo-Json -Depth 5|Set-Content (Join-Path (Get-AwnReportRoot) 'artifacts/learning-runtime-sql-result.json') -Encoding utf8
Write-Output ('PASS '+$result.Count+' learning SQL invariant checks.')
