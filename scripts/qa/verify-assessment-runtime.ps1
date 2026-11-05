. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
$x=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/assessment-ui-fixture.json') -Raw|ConvertFrom-Json
if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Owned QA database required'}
$c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
$cases=@(
 @{name='Released source question frozen';expected=52302;body="UPDATE assessment.Question SET Prompt=N'tamper' WHERE QuestionId=@question;"},
 @{name='Published exam questions frozen';expected=52604;body='UPDATE assessment.ExamQuestion SET MaximumScore=MaximumScore+1 WHERE ExamId=@exam;'},
 @{name='Published exam identity frozen';expected=52606;body="UPDATE assessment.Exam SET Title=N'tamper' WHERE ExamId=@exam;"},
 @{name='Submitted answers frozen';expected=52608;body='UPDATE assessment.ExamResponse SET AnswerJson=N''{"value":["B"]}'' WHERE ExamResponseId=@response;'},
 @{name='Announced grades frozen';expected=52609;body='UPDATE assessment.ExamResponse SET Score=0 WHERE ExamResponseId=@response;'},
 @{name='Attempt cannot be reopened';expected=52610;body="UPDATE assessment.ExamAttempt SET Status='in_progress' WHERE ExamAttemptId=@attempt;"},
 @{name='Review history immutable';expected=52601;body='DELETE assessment.ExamReview WHERE ExamId=@exam;'},
 @{name='Grading history immutable';expected=52602;body="UPDATE assessment.ExamResponseRevision SET Feedback=N'tamper' WHERE ExamResponseId=@response;"},
 @{name='Runtime cannot delete review history';expected=229;runtime=$true;body='DELETE assessment.ExamReview WHERE ExamId=@exam;'},
 @{name='Runtime cannot delete grading history';expected=229;runtime=$true;body='DELETE assessment.ExamResponseRevision WHERE ExamResponseId=@response;'},
 @{name='Historical grade bounded by question maximum';expected=52605;body='INSERT assessment.ExamResponseRevision(SchoolId,ExamResponseId,Score,GradedByUserId)SELECT r.SchoolId,r.ExamResponseId,q.MaximumScore+0.1,old.GradedByUserId FROM assessment.ExamResponse r JOIN assessment.ExamQuestion q ON q.ExamQuestionId=r.ExamQuestionId CROSS APPLY(SELECT TOP(1) GradedByUserId FROM assessment.ExamResponseRevision v WHERE v.ExamResponseId=r.ExamResponseId)old WHERE r.ExamResponseId=@response;'}
)
$result=@()
try{
 $c.Open();$cmd=$c.CreateCommand();$cmd.CommandText="CREATE USER QA_Assessment_Runtime_026 WITHOUT LOGIN;ALTER ROLE awn_backend ADD MEMBER QA_Assessment_Runtime_026;SELECT TOP(1) ExamResponseId FROM assessment.ExamResponse WHERE ExamAttemptId=@id AND Score>0 ORDER BY ExamResponseId;";[void]$cmd.Parameters.AddWithValue('@id',[guid]$x.attempt);$response=[guid]$cmd.ExecuteScalar()
 foreach($case in $cases){$t=$c.BeginTransaction();try{
  $body=if($case.runtime){"EXECUTE AS USER=N'QA_Assessment_Runtime_026';BEGIN TRY "+$case.body+" REVERT;END TRY BEGIN CATCH IF XACT_STATE()<>0 ROLLBACK;REVERT;THROW;END CATCH;"}else{$case.body}
  $cmd=$c.CreateCommand();$cmd.Transaction=$t;$cmd.CommandText=$body;[void]$cmd.Parameters.AddWithValue('@exam',[guid]$x.examId);[void]$cmd.Parameters.AddWithValue('@attempt',[guid]$x.attempt);[void]$cmd.Parameters.AddWithValue('@question',[guid]$x.question);[void]$cmd.Parameters.AddWithValue('@response',$response);$number=0
  try{[void]$cmd.ExecuteNonQuery()}catch [System.Data.SqlClient.SqlException]{$number=$_.Exception.Number}
  if($number -ne $case.expected){throw ($case.name+': expected '+$case.expected+' actual '+$number)}
  $result+=@{name=$case.name;result='PASS';error=$number}
 }finally{try{$t.Rollback()}catch{};$t.Dispose()}}
}finally{$c.Dispose()}
@{database=$state.Database;verifiedAt=(Get-Date -Format o);checks=$result.Count;cases=$result;result='PASS';fixtureWritesRolledBack=$true}|ConvertTo-Json -Depth 5|Set-Content (Join-Path (Get-AwnReportRoot) 'artifacts/assessment-runtime-sql-result.json') -Encoding utf8
Write-Output ('PASS '+$result.Count+' assessment SQL invariant checks.')
