$ErrorActionPreference='Stop'
$awnTestConnection='Server=localhost;Initial Catalog=Awn_MigrationTest_20261031;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Asynchronous Processing=True'
function Invoke-Probe([string]$q){$c=New-Object System.Data.SqlClient.SqlConnection($awnTestConnection);$c.Open();try{$m=$c.CreateCommand();$m.CommandText=$q;$m.CommandTimeout=30;return $m.ExecuteScalar()}finally{$c.Dispose()}}
$awnTestSource=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'TEST-WORKFLOW-AND-PARENT-UPDATES.sql'))
$awnPrefix=$awnTestSource.Substring(0,$awnTestSource.IndexOf('DECLARE @Cases table'))
$awnPrefix=[regex]::Replace($awnPrefix,"IF DB_NAME\(\) NOT IN \([^\r\n]+\) THROW 51010", "IF DB_NAME() <> N'Awn_MigrationTest_20261031' THROW 51010")
$awnPrefix+="DECLARE @run nvarchar(max)=@Fixture+N'COMMIT; SELECT CONCAT(@s,''|'',@u,''|'',@payment,''|'',@attempt,''|'',@emp,''|'',@guardian,''|'',@student);'; EXEC sys.sp_executesql @run;"
$awnIds=([string](Invoke-Probe $awnPrefix)).Split('|');if($awnIds.Count-ne 7){throw 'Fixture missing'}
$s,$u,$pay,$attempt,$emp,$guardian,$student=$awnIds
function Race-Probe([string]$label,[string]$first,[string]$second,[string]$expected){
 $a=New-Object System.Data.SqlClient.SqlConnection($awnTestConnection);$b=New-Object System.Data.SqlClient.SqlConnection($awnTestConnection)
 try{$a.Open();$b.Open();$x=$a.CreateCommand();$y=$b.CreateCommand();$x.CommandTimeout=30;$y.CommandTimeout=30
 $x.CommandText="SET XACT_ABORT ON; BEGIN TRAN; $first; WAITFOR DELAY '00:00:01'; COMMIT;";$y.CommandText="SET XACT_ABORT ON; $second"
 $t1=$x.ExecuteNonQueryAsync();Start-Sleep -Milliseconds 150;$t2=$y.ExecuteNonQueryAsync();$ok=0;$rejected=0
 foreach($t in @($t1,$t2)){try{[void]$t.GetAwaiter().GetResult();$ok++}catch{if($_.Exception.ToString()-match $expected){$rejected++}else{throw}}}
 if($ok-ne 1 -or $rejected-ne 1){throw "$label invalid race result"};Write-Output "PASS $label : one accepted, one rejected"
 }finally{$a.Dispose();$b.Dispose()}
}
Race-Probe 'refund cap' "EXEC finance.ReversePayment '$s','$pay','$u',60,N'Race',N'RACE-R1'" "EXEC finance.ReversePayment '$s','$pay','$u',60,N'Race',N'RACE-R2'" 'remaining settled amount|deadlock'
$refund=Invoke-Probe "SELECT SUM(Amount) FROM finance.PaymentReversal WHERE PaymentId='$pay'";if($refund-ne 60){throw 'Refund cap violated'}
$a1=[guid]::NewGuid().ToString();$a2=[guid]::NewGuid().ToString()
[void](Invoke-Probe "INSERT finance.PaymentAttempt(PaymentAttemptId,SchoolId,InstallmentId,ProviderCode,IdempotencyKey,Amount,CurrencyCode,Status) SELECT '$a1',SchoolId,InstallmentId,'QA','RACE-P1',60,'JOD','pending' FROM finance.PaymentAttempt WHERE PaymentAttemptId='$attempt'; INSERT finance.PaymentAttempt(PaymentAttemptId,SchoolId,InstallmentId,ProviderCode,IdempotencyKey,Amount,CurrencyCode,Status) SELECT '$a2',SchoolId,InstallmentId,'QA','RACE-P2',60,'JOD','pending' FROM finance.PaymentAttempt WHERE PaymentAttemptId='$attempt';")
Race-Probe 'payment cap' "EXEC finance.SettlePaymentAttempt '$s','$a1','$u',N'RACE-S1'" "EXEC finance.SettlePaymentAttempt '$s','$a2','$u',N'RACE-S2'" 'InstallmentSettlement|deadlock'
$count=Invoke-Probe "SELECT COUNT(*) FROM finance.Payment WHERE PaymentAttemptId IN ('$a1','$a2')";if($count-ne 1){throw 'Payment race invariant violated'}
$slot=[guid]::NewGuid().ToString();[void](Invoke-Probe "INSERT operations.OfficeHourSlot(OfficeHourSlotId,SchoolId,EmployeeId,StartsAtUtc,EndsAtUtc) VALUES('$slot','$s','$emp','20261101 10:00','20261101 11:00')")
$q="INSERT operations.Appointment(SchoolId,OfficeHourSlotId,GuardianId,StudentId,Reason) VALUES('$s','$slot','$guardian','$student',N'Race');"
Race-Probe 'appointment uniqueness' $q $q 'duplicate|deadlock'
$count=Invoke-Probe "SELECT COUNT(*) FROM operations.Appointment WHERE OfficeHourSlotId='$slot'";if($count-ne 1){throw 'Booking race invariant violated'}
'PASS all concurrency invariants; fixture remains only in disposable migration test database.'
