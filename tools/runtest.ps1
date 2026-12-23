param([string]$File, [string]$Script, [string]$Log, [int]$Timeout = 150)
# Runs one --eval test script in the debug build, from the openpub folder:
#   .\tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\booktest.js -Log out\log-booktest.txt
# Test windows open on the second monitor (if there is one) and don't take the keyboard, and the
# debug build's console window isn't shown.
if (-not $env:OPENPUB_TEST_POS) {
    Add-Type -AssemblyName System.Windows.Forms
    $other = [System.Windows.Forms.Screen]::AllScreens | Where-Object { -not $_.Primary } | Select-Object -First 1
    $env:OPENPUB_TEST_POS = if ($other) { "{0},{1}" -f ($other.Bounds.X + 20), ($other.Bounds.Y + 20) } else { "20,20" }
}
# (a script that starts with "// with: x.js" has tools\x.js put in front of it)
$first = Get-Content -LiteralPath $Script -TotalCount 1
if ($first -match '^// with: ([\w-]+\.js)') {
    $full = (Resolve-Path -LiteralPath $Script).ProviderPath
    $both = [IO.File]::ReadAllText((Resolve-Path -LiteralPath ('tools\' + $Matches[1])).ProviderPath) + "`n" + [IO.File]::ReadAllText($full)
    $Script = 'out\with-' + [IO.Path]::GetFileName($full)
    [IO.File]::WriteAllText((Join-Path (Get-Location).ProviderPath $Script), $both)
}
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = (Resolve-Path -LiteralPath 'target\debug\openpub.exe').Path
# (.ProviderPath: a network path stays \\server\share, not "Microsoft.PowerShell.Core\FileSystem::...")
$psi.Arguments = '"' + (Resolve-Path -LiteralPath $File).ProviderPath + '" "--eval=' + $Script + '"'
$psi.WorkingDirectory = (Get-Location).Path
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardOutput = $true
# (the app writes UTF-8: read as the console's code page, "—" came out as three letters)
$psi.StandardOutputEncoding = [Text.Encoding]::UTF8
$p = [System.Diagnostics.Process]::Start($psi)
$out = $p.StandardOutput.ReadToEndAsync()
if (-not $p.WaitForExit($Timeout * 1000)) { Write-Host "TIMEOUT - killing"; $p.Kill(); $p.WaitForExit(5000) | Out-Null }
$text = $out.Result
Set-Content -LiteralPath $Log -Value $text -Encoding UTF8
Get-Content -LiteralPath $Log
