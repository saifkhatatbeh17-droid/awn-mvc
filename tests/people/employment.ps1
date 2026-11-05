param([ValidateSet('Assign','EndAssignment','Contract','EndContract')][string]$Action,[guid]$EmployeeId)
. (Join-Path $PSScriptRoot '../../scripts/output-paths.ps1')
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Isolated database required'}
$connection=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
try{
 $connection.Open();$cmd=$connection.CreateCommand()
 $cmd.Parameters.Add('@employee',[Data.SqlDbType]::UniqueIdentifier).Value=$EmployeeId
 $cmd.Parameters.Add('@school',[Data.SqlDbType]::UniqueIdentifier).Value=[guid]$state.PrimarySchoolId
 $guard="IF NOT EXISTS(SELECT 1 FROM people.EmployeeProfile WHERE EmployeeId=@employee AND SchoolId=@school AND EmployeeNumber=N'P-EMP-1') THROW 52560,'Expected isolated employee fixture.',1;"
 $body=switch($Action){
 'Assign' {@'
DECLARE @subject uniqueidentifier=NEWID();
INSERT academic.Subject(SubjectId,SchoolId,Code,Name) VALUES(@subject,@school,N'P-STAFF',N'Isolated staff fixture');
INSERT academic.TeachingAssignment(SchoolId,SchoolYearId,TermId,EmployeeId,SubjectId,ClassSectionId)
SELECT @school,y.SchoolYearId,t.TermId,@employee,@subject,c.ClassSectionId
FROM core.SchoolYear y JOIN core.AcademicTerm t ON t.SchoolYearId=y.SchoolYearId AND t.Code=N'UI-T1'
JOIN academic.ClassSection c ON c.SchoolYearId=y.SchoolYearId AND c.Code=N'UI-C'
WHERE y.SchoolId=@school AND y.Code=N'UI-2040';
IF @@ROWCOUNT<>1 THROW 52561,'Academic fixture missing.',1;
'@}
 'EndAssignment' {"UPDATE academic.TeachingAssignment SET Status='ended' WHERE EmployeeId=@employee AND SchoolId=@school;"}
 'Contract' {"INSERT hr.EmploymentContract(SchoolId,EmployeeId,ContractNumber,ContractType,StartDate,Status) VALUES(@school,@employee,N'P-STAFF',N'full_time','20200101','active');"}
 'EndContract' {"UPDATE hr.EmploymentContract SET Status='terminated',EndDate='20260101' WHERE EmployeeId=@employee AND SchoolId=@school;"}
 }
 $cmd.CommandText='SET XACT_ABORT ON;BEGIN TRANSACTION;'+$guard+$body+'COMMIT;'
 [void]$cmd.ExecuteNonQuery()
}finally{$connection.Dispose()}
