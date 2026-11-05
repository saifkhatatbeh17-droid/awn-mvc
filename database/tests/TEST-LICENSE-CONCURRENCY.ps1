$ErrorActionPreference='Stop'
$cs='Server=localhost;Initial Catalog=Awn_SQLAcceptance_20261031;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Asynchronous Processing=True'
function Run-QA([string]$q){$c=New-Object System.Data.SqlClient.SqlConnection($cs);$c.Open();try{$m=$c.CreateCommand();$m.CommandText=$q;$m.CommandTimeout=30;$m.ExecuteScalar()}finally{$c.Dispose()}}
$o=[guid]::NewGuid().ToString();$p=[guid]::NewGuid().ToString()
[void](Run-QA "INSERT core.Organization(OrganizationId,Code,Name,CountryCode) VALUES('$o',N'QA-RACE',N'QA','JO'); INSERT core.LicensePlan(LicensePlanId,Code,Name,MaximumSchools,MaximumStudents) VALUES('$p',N'QA-RACE',N'QA',1,10); INSERT core.OrganizationLicense(OrganizationId,LicensePlanId,ValidFrom,ValidTo,Status) VALUES('$o','$p','20260101','20271231','active');")
$c1=New-Object System.Data.SqlClient.SqlConnection($cs);$c2=New-Object System.Data.SqlClient.SqlConnection($cs)
try{
 $c1.Open();$c2.Open();$a=$c1.CreateCommand();$b=$c2.CreateCommand();$a.CommandTimeout=30;$b.CommandTimeout=30
 $a.CommandText="SET XACT_ABORT ON; BEGIN TRAN; INSERT core.School(OrganizationId,Code,Name,TimeZoneId) VALUES('$o',N'QA1',N'QA','Asia/Amman'); WAITFOR DELAY '00:00:02'; COMMIT;"
 $b.CommandText="SET XACT_ABORT ON; BEGIN TRAN; INSERT core.School(OrganizationId,Code,Name,TimeZoneId) VALUES('$o',N'QA2',N'QA','Asia/Amman'); COMMIT;"
 $t1=$a.ExecuteNonQueryAsync();Start-Sleep -Milliseconds 200;$t2=$b.ExecuteNonQueryAsync();$ok=0;$rejected=0
 foreach($t in @($t1,$t2)){try{[void]$t.GetAwaiter().GetResult();$ok++}catch{if($_.Exception.ToString() -match '52305|license capacity|deadlock'){$rejected++}else{throw}}}
 if($ok-ne 1 -or $rejected-ne 1){throw 'Unexpected concurrency outcome'}
 $count=Run-QA "SELECT COUNT(*) FROM core.School WHERE OrganizationId='$o'"
 if($count-ne 1){throw 'License capacity violated'}
 'PASS: concurrent school creation preserves maximum of one; one writer accepted, one rejected.'
}finally{$c1.Dispose();$c2.Dispose();[void](Run-QA "DELETE core.School WHERE OrganizationId='$o'; DELETE core.OrganizationLicense WHERE OrganizationId='$o'; DELETE core.LicensePlan WHERE LicensePlanId='$p'; DELETE core.Organization WHERE OrganizationId='$o';")}
