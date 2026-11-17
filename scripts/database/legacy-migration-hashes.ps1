# Shared by migrate.ps1 and the release verification scripts.
function Test-AwnLegacyLineEndingHash([string]$Name,[string]$RecordedHash,[byte[]]$Bytes){
 # These historical checksums differ from the current files only in line endings.
 # Recompute the recorded byte format and allow only these exact legacy hashes.
 $legacyHashes=@{
  '042_teacher_grade_sheet.sql'='57B539987BE0B806715B758465AD1C561152FA922775CF048DC81E0E40FBF0A8'
  '044_cover_recorded_absence.sql'='F7B87A553617ABE7012BF808EF73555295AA27701AE90E24BEACF86BB14B3950'
  '045_department_export_ownership.sql'='BBC27CB7CBA5F2CC8B9BB601823276A3B5CF7D6E98D55E787C15D0EC3BD41389'
  '046_principal_teaching_load.sql'='00EE68A64261F7DE58FD17B4A58F995DBA26562D44DE6F8FED2AF8ED371184FE'
  '047_principal_employment_boundary.sql'='FDD83D20AD518F02AAD580E2C8C2436D544403F5DE177ABD0F8FB6B8CA712E4C'
  '048_school_workload_configuration.sql'='A15B66B84EE8EB2F133956590004989FCD8C4549DFD70FB5F4D135AEC6366AF0'
  '049_principal_leave_hr_review.sql'='0D87968A8421E86EC00374DE4D7188A8F310F57C6940196A430F270AD7404DB6'
 }
 if(!$legacyHashes.ContainsKey($Name) -or $legacyHashes[$Name] -cne $RecordedHash){return $false}
 $utf8=New-Object System.Text.UTF8Encoding($false,$true)
 try{$normalized=$utf8.GetString($Bytes).Replace("`r`n","`n")}catch [System.Text.DecoderFallbackException]{return $false}
 if($Name -in @('042_teacher_grade_sheet.sql','044_cover_recorded_absence.sql') -and $normalized.EndsWith("`n")){
  $normalized=$normalized.Substring(0,$normalized.Length-1)+"`r`n"
 }
 $sha=[Security.Cryptography.SHA256]::Create()
 try{$actual=[BitConverter]::ToString($sha.ComputeHash($utf8.GetBytes($normalized))).Replace('-','')}
 finally{$sha.Dispose()}
 return $actual -ceq $RecordedHash
}
