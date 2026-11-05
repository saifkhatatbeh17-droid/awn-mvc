param([string]$BackupPath='',[switch]$Draft)
$ErrorActionPreference='Stop'
$awnRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$awnStatusPath=Join-Path $awnRoot 'database/release-status.json'
if(-not(Test-Path -LiteralPath $awnStatusPath)){throw 'Release review status is missing.'}
$awnStatus=Get-Content -LiteralPath $awnStatusPath -Raw | ConvertFrom-Json
if($awnStatus.approved -ne $true -and -not $Draft){throw "Release is not approved. Resolve the findings in $($awnStatus.report) before packaging."}
if(-not $Draft -and -not $BackupPath){throw 'Final SQL release requires a tested backup.'}
if($BackupPath -and $awnStatus.backupSha256 -and (Get-FileHash -LiteralPath $BackupPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $awnStatus.backupSha256){throw 'Backup differs from the tested approved backup.'}
$awnReleaseRoot=[IO.Path]::GetFullPath((Join-Path $awnRoot '../أرشيف عون/releases'))
$awnStamp=[DateTime]::UtcNow.ToString('yyyyMMdd-HHmmssfff')
if($Draft){$awnStamp='RC-'+$awnStamp}
$awnArtifactRoot=[IO.Path]::GetFullPath((Join-Path $awnRoot '../أرشيف عون/artifacts/releases'))
$awnTarget=Join-Path $awnArtifactRoot "Awn-SQL-$awnStamp"
$awnFinal=Join-Path $awnReleaseRoot "Awn-SQL-$awnStamp"
if(-not $awnTarget.StartsWith($awnArtifactRoot+[IO.Path]::DirectorySeparatorChar) -or -not $awnFinal.StartsWith($awnReleaseRoot+[IO.Path]::DirectorySeparatorChar)){throw 'Invalid staging/release path.'}
if(Test-Path -LiteralPath $awnTarget){throw 'Release target already exists.'}
if($BackupPath -and -not(Test-Path -LiteralPath $BackupPath -PathType Leaf)){throw 'Backup file not found.'}
New-Item -ItemType Directory -Path $awnTarget -Force | Out-Null
$awnDbTarget=Join-Path $awnTarget 'database'
New-Item -ItemType Directory -Path $awnDbTarget -Force | Out-Null
foreach($awnPart in @('migrations','scripts','tests','docs','catalog')){Copy-Item -LiteralPath (Join-Path $awnRoot "database/$awnPart") -Destination $awnDbTarget -Recurse}
Copy-Item -LiteralPath (Join-Path $awnRoot 'database/README-AR.md') -Destination $awnDbTarget
$awnPackagedStatus=$awnStatus | ConvertTo-Json -Depth 10 | ConvertFrom-Json
$awnExternalReports=Join-Path $awnRoot '../تقارير'
if(Test-Path -LiteralPath $awnExternalReports){
 Copy-Item -LiteralPath $awnExternalReports -Destination (Join-Path $awnTarget 'تقارير') -Recurse
 $awnPackagedStatus.report='تقارير/'+[IO.Path]::GetFileName($awnStatus.report)
}
$awnPackagedStatus | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $awnDbTarget 'release-status.json') -Encoding UTF8
New-Item -ItemType Directory -Path (Join-Path $awnTarget 'scripts/database') -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $awnRoot 'scripts/database/migrate.ps1') -Destination (Join-Path $awnTarget 'scripts/database')
if($BackupPath){
 New-Item -ItemType Directory -Path (Join-Path $awnTarget 'backup') | Out-Null
 Copy-Item -LiteralPath $BackupPath -Destination (Join-Path $awnTarget 'backup/Awn.bak')
}
$awnEvidenceSource=[IO.Path]::GetFullPath((Join-Path $awnRoot '../أرشيف عون/artifacts/database/validation'))
New-Item -ItemType Directory -Path (Join-Path $awnTarget 'evidence') -Force | Out-Null
$awnEvidencePrefix=if($awnStatus.evidencePrefix){$awnStatus.evidencePrefix}else{'final21'}
foreach($awnEvidence in @(("$awnEvidencePrefix-clean-install.txt"),("$awnEvidencePrefix-clean-tests.txt"),("$awnEvidencePrefix-restored-tests.txt"),("$awnEvidencePrefix-comparison.txt"))){
 Copy-Item -LiteralPath (Join-Path $awnEvidenceSource $awnEvidence) -Destination (Join-Path $awnTarget 'evidence')
}
$awnBackupNote=if($BackupPath){'يتضمن backup/Awn.bak. راجع تقرير النسخ والاستعادة لمعرفة نسخة المخطط والبيئة المختبرة؛ التغليف لا يختبر ملف backup تلقائيًا.'}else{'هذه حزمة SQL وتوثيق؛ لا تحتوي ملف backup. يمكن إعادة التغليف مع -BackupPath لإدراج نسخة مختبرة.'}
@"
# عون — حزمة SQL $awnStamp

حالة الاعتماد: $($awnStatus.approved). بادئة RC تعني نسخة مراجعة وليست تسليمًا نهائيًا معتمدًا.

$awnBackupNote

التثبيت: أنشئ قاعدة Awn فارغة ثم نفذ database/scripts/INSTALL-AWN.sql كاملًا باستخدام SSMS أو sqlcmd -b. لا تنفذ حزمة التثبيت على قاعدة مستعادة أو غير فارغة.

مخططات السكيما وERD: https://github.com/saifkhatatbeh17-droid/diagram. التوثيق والاختبارات وحدود النطاق: database/README-AR.md وdatabase/docs/.

الملفات داخل هذه الحزمة نسخ من المصدر لحظة التغليف، وتحفظ بصماتها في SHA256SUMS.txt.
"@ | Set-Content -LiteralPath (Join-Path $awnTarget 'README.md') -Encoding UTF8
$awnHashes=Get-ChildItem -LiteralPath $awnTarget -File -Recurse | Sort-Object FullName | ForEach-Object {
 $awnRelative=$_.FullName.Substring($awnTarget.Length+1).Replace('\','/')
 "$((Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant())  $awnRelative"
}
Set-Content -LiteralPath (Join-Path $awnTarget 'SHA256SUMS.txt') -Value $awnHashes -Encoding UTF8
$awnZip="$awnTarget.zip"
Compress-Archive -LiteralPath $awnTarget -DestinationPath $awnZip -CompressionLevel Optimal
"$((Get-FileHash -LiteralPath $awnZip -Algorithm SHA256).Hash.ToLowerInvariant())  $([IO.Path]::GetFileName($awnZip))" | Set-Content -LiteralPath "$awnZip.sha256" -Encoding ASCII
# Publish only after every file and archive hash has been produced.
New-Item -ItemType Directory -Path $awnReleaseRoot -Force | Out-Null
foreach($awnPublished in @($awnFinal,"$awnFinal.zip","$awnFinal.zip.sha256")){if(Test-Path -LiteralPath $awnPublished){throw 'Refusing to replace an existing release.'}}
Move-Item -LiteralPath $awnTarget -Destination $awnFinal
Move-Item -LiteralPath $awnZip -Destination "$awnFinal.zip"
Move-Item -LiteralPath "$awnZip.sha256" -Destination "$awnFinal.zip.sha256"
Write-Output "Release created: $awnFinal.zip"
