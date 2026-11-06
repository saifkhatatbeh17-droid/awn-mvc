$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runner=Join-Path $root 'scripts/database/migrate.ps1'
$tokens=$null
$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($runner,[ref]$tokens,[ref]$errors)
if($errors.Count){throw ($errors | Out-String)}
$legacyCheck=$ast.Find({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Test-AwnLegacyLineEndingHash'},$true)
if(!$legacyCheck){throw 'The migration runner has no legacy hash verifier.'}
# Run the production verifier without invoking the database runner.
. ([scriptblock]::Create($legacyCheck.Extent.Text))

$hashes=@{
 '042_teacher_grade_sheet.sql'='57B539987BE0B806715B758465AD1C561152FA922775CF048DC81E0E40FBF0A8'
 '044_cover_recorded_absence.sql'='F7B87A553617ABE7012BF808EF73555295AA27701AE90E24BEACF86BB14B3950'
 '045_department_export_ownership.sql'='BBC27CB7CBA5F2CC8B9BB601823276A3B5CF7D6E98D55E787C15D0EC3BD41389'
 '046_principal_teaching_load.sql'='00EE68A64261F7DE58FD17B4A58F995DBA26562D44DE6F8FED2AF8ED371184FE'
 '047_principal_employment_boundary.sql'='FDD83D20AD518F02AAD580E2C8C2436D544403F5DE177ABD0F8FB6B8CA712E4C'
 '048_school_workload_configuration.sql'='A15B66B84EE8EB2F133956590004989FCD8C4549DFD70FB5F4D135AEC6366AF0'
 '049_principal_leave_hr_review.sql'='0D87968A8421E86EC00374DE4D7188A8F310F57C6940196A430F270AD7404DB6'
}
$utf8=[Text.Encoding]::UTF8
foreach($name in $hashes.Keys){
 $source=$utf8.GetString([IO.File]::ReadAllBytes((Join-Path $root ('database/migrations/'+$name))))
 $lf=$source.Replace("`r`n","`n")
 $crlf=$lf.Replace("`n","`r`n")
 foreach($content in @($lf,$crlf)){
  if(!(Test-AwnLegacyLineEndingHash $name $hashes[$name] ($utf8.GetBytes($content)))){throw "Rejected verified legacy content for $name"}
 }
 $changed=$lf.Replace('SET ANSI_NULLS ON;','SET ANSI_NULLS OFF;')
 if($changed -ceq $lf){$changed=$lf+"SELECT 1;`n"}
 if(Test-AwnLegacyLineEndingHash $name $hashes[$name] ($utf8.GetBytes($changed))){throw "Accepted altered SQL in $name"}
}
$unknown='040_homeroom_registry.sql'
$unknownBytes=[IO.File]::ReadAllBytes((Join-Path $root ('database/migrations/'+$unknown)))
if(Test-AwnLegacyLineEndingHash $unknown '5F254B138937BCFA02C97E6E5747AD045AD36DE465B1C75E663C2EB1D38E0E3B' $unknownBytes){throw 'Accepted the unexplained 040 mismatch'}
$teacherSheet='042_teacher_grade_sheet.sql'
$teacherSheetBytes=[IO.File]::ReadAllBytes((Join-Path $root ('database/migrations/'+$teacherSheet)))
if(Test-AwnLegacyLineEndingHash $teacherSheet ('A'*64) $teacherSheetBytes){throw 'Accepted an unrecognized checksum for 042'}
Write-Output 'PASS verified legacy LF/CRLF migration checksums; edited SQL and unknown historical checksums still fail closed.'
