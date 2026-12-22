# Runs every test suite of tools\suites.ps1 in groups at the same time (each group one window at
# a time, at its own place on the second monitor so that no window is wholly covered: a covered
# one may stop drawing), then prints what failed and how many summaries there were.
#   powershell -File tools\suites-parallel.ps1 [-Groups 4]
# Suites that hand something to the next one stay together, in order. A suite that fails here is
# run again on its own before it counts: a busy computer can upset one that measures time.
param([int]$Groups = 4)
Set-Location (Split-Path -Parent $PSScriptRoot)
$names = Select-String -Path tools\suites.ps1 -Pattern "^\s*@\('[^']+',\s*'(\w+)',\s*\d+\)" | ForEach-Object { $_.Matches[0].Groups[1].Value }
$chains = @(, @('cliptest', 'cliptest2')) # one after the other
$units = @(); $chained = $chains | ForEach-Object { $_ }
foreach ($c in $chains) { $units += , $c }
foreach ($n in $names) { if ($chained -notcontains $n) { $units += , @($n) } }
$sets = @(); for ($i = 0; $i -lt $Groups; $i++) { $sets += , (New-Object System.Collections.ArrayList) }
$i = 0; foreach ($u in $units) { foreach ($n in $u) { [void]$sets[$i % $Groups].Add($n) }; $i++ }
Add-Type -AssemblyName System.Windows.Forms
$other = [System.Windows.Forms.Screen]::AllScreens | Where-Object { -not $_.Primary } | Select-Object -First 1
$x0 = 20; $y0 = 20; if ($other) { $x0 = $other.Bounds.X + 20; $y0 = $other.Bounds.Y + 20 }
$jobs = @()
for ($i = 0; $i -lt $Groups; $i++) {
    $env:OPENPUB_TEST_POS = "{0},{1}" -f ($x0 + 70 * $i), ($y0 + 50 * $i)
    $jobs += Start-Process powershell -ArgumentList (@('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools\suites.ps1') + $sets[$i]) -NoNewWindow -PassThru -RedirectStandardOutput "out\suites-group$i.txt" -RedirectStandardError "out\suites-group$i.err.txt"
}
$jobs | ForEach-Object { $_.WaitForExit() }
Remove-Item Env:OPENPUB_TEST_POS
$sum = 0; $bad = @()
for ($i = 0; $i -lt $Groups; $i++) {
    $suite = ''
    foreach ($l in Get-Content "out\suites-group$i.txt") {
        if ($l -match '^== (\w+)') { $suite = $Matches[1] }
        if ($l -match 'SUMMARY') { $sum++ }
        if ($l -match '\bFAIL (?!$)|TIMEOUT|\b[1-9]\d* (FAIL|failed)\b') { "$suite : $($l.Substring(0, [Math]::Min(300, $l.Length)))"; if ($bad -notcontains $suite) { $bad += $suite } }
    }
}
"summaries: $sum (suites: $($names.Count))"
if ($bad) { "again, on their own: $bad"; & "$PSScriptRoot\suites.ps1" @bad | Where-Object { $_ -match '==|FAIL|SUMMARY|TIMEOUT' } } else { 'nothing failed' }
