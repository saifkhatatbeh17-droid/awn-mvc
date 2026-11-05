# QA evidence and disposable builds are separate from application source.
function Get-AwnReportRoot {
 if($env:AWN_REPORTS_ROOT){return [IO.Path]::GetFullPath($env:AWN_REPORTS_ROOT)}
 return [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../تقارير عون'))
}
function Get-AwnReportPath([string]$Relative) {
 return Join-Path (Get-AwnReportRoot) $Relative
}
