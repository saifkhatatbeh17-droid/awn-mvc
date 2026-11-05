. (Join-Path $PSScriptRoot '../output-paths.ps1')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$state=Get-Content (Join-Path (Get-AwnReportRoot) 'artifacts/academic-qa-context.json') -Raw|ConvertFrom-Json
if($state.Database -notmatch '^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$'){throw 'Only isolated QA storage may be copied.'}
$source=[IO.Path]::GetFullPath((Join-Path (Get-AwnReportRoot) ('artifacts/qa-private-files/'+$state.Database))).TrimEnd('\')
$target=[IO.Path]::GetFullPath((Join-Path (Get-AwnReportRoot) ('artifacts/qa-private-files-copy/'+$state.Database))).TrimEnd('\')
$artifactRoot=[IO.Path]::GetFullPath((Join-Path (Get-AwnReportRoot) 'artifacts')).TrimEnd('\')
foreach($path in @($source,$target)){if(-not $path.StartsWith($artifactRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Storage verification escaped project artifacts.'}}
$c=New-Object System.Data.SqlClient.SqlConnection("Server=localhost;Database=$($state.Database);Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
$count=0
try{$c.Open();$cmd=$c.CreateCommand();$cmd.CommandText="SELECT StorageKey,CONVERT(varchar(64),Sha256,2) FROM core.FileObject WHERE Status='active';";$reader=$cmd.ExecuteReader();try{while($reader.Read()){
 $key=$reader.GetString(0);$original=[IO.Path]::GetFullPath((Join-Path $source $key));$restored=[IO.Path]::GetFullPath((Join-Path $target $key))
 if(-not $original.StartsWith($source+'\',[StringComparison]::OrdinalIgnoreCase) -or -not $restored.StartsWith($target+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'A storage key escaped its owned directory.'}
 New-Item -ItemType Directory -Path (Split-Path $restored) -Force|Out-Null;Copy-Item -LiteralPath $original -Destination $restored
 if((Get-FileHash -LiteralPath $original -Algorithm SHA256).Hash -ne $reader.GetString(1) -or (Get-FileHash -LiteralPath $restored -Algorithm SHA256).Hash -ne $reader.GetString(1)){throw 'A restored private file differs from its SQL hash.'}
 $count++
}}finally{$reader.Dispose()}}finally{$c.Dispose()}
if($count -lt 1){throw 'No active fixture file was available to verify.'}
[ordered]@{verifiedAt=(Get-Date -Format o);database=$state.Database;files=$count;sqlHashes='PASS';restoredHashes='PASS';result='PASS'}|ConvertTo-Json|Set-Content (Join-Path (Get-AwnReportRoot) 'artifacts/private-storage-verification.json') -Encoding utf8
Write-Output "PASS $count private files copied/restored and matched to their SQL SHA256 hashes."
