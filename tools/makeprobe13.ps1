# Thirteenth Publisher test publications: page-number styles and starting numbers, one file each
# (they are set for a section). Usage: powershell -File tools\makeprobe13.ps1 -Out samples\probe
param([string]$Out = 'samples\probe', [string]$Base = (Join-Path $PSScriptRoot '..\samples\probe\probe-headers.pub'))
$ErrorActionPreference = 'Stop'
$Out = (Resolve-Path $Out).Path
$app = New-Object -ComObject Publisher.Application
$base = (Resolve-Path -LiteralPath $Base).Path
try {
    # (name, format, start) - PbPageNumberFormat: 0 arabic 1 upper roman 2 lower roman 3 upper letter 4 lower letter
    foreach ($t in @('plain', 0, 1), @('start5', 0, 5), @('roman', 2, 1), @('uroman7', 1, 7), @('letter', 4, 1), @('uletter', 3, 1)) {
        $path = Join-Path $Out "probe-number-$($t[0]).pub"
        Copy-Item $base $path -Force
        $d = $app.Open($path, $false, $false, 3)
        $s = $d.Sections.Item(1)
        try { $s.PageNumberFormat = $t[1] } catch { Write-Host "$($t[0]) format: $($_.Exception.Message)" }
        if ($t[2] -ne 1) { try { $s.ContinueNumbersFromPreviousSection = $false } catch {}; try { $s.PageNumberStart = $t[2] } catch { Write-Host "$($t[0]) start: $($_.Exception.Message)" } }
        Write-Host "$($t[0]): sections $($d.Sections.Count) format $($s.PageNumberFormat) start $($s.PageNumberStart) continue $($s.ContinueNumbersFromPreviousSection)"
        if ($t[0] -eq 'roman') { $s.PageNumberFormat | Out-Null; $d.Pages.Item(2).SaveAsPicture((Join-Path $PSScriptRoot '..\out\p3\num-roman2.png')) }
        $d.Save(); $d.Close()
    }
}
finally {
    $app.Quit()
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
