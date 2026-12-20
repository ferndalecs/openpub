# Eleventh Publisher test publication: WordArt in the stop, chevron, ring and deflate-inflate shapes.
# Usage: powershell -File tools\makeprobe11.ps1 -Out samples\probe
param([string]$Out = 'samples\probe', [string]$Base = (Join-Path $PSScriptRoot '..\samples\Worksheet_8.pub'))
$ErrorActionPreference = 'Stop'
$Out = (Resolve-Path $Out).Path
$app = New-Object -ComObject Publisher.Application
$base = (Resolve-Path -LiteralPath $Base).Path
try {
    $path = Join-Path $Out 'probe-wordart2.pub'
    Copy-Item $base $path -Force
    $d = $app.Open($path, $false, $false, 3)
    while ($d.Pages.Count -gt 1) { $d.Pages.Item($d.Pages.Count).Delete() }
    $p = $d.Pages.Item(1)
    while ($p.Shapes.Count -gt 0) { $p.Shapes.Item(1).Delete() }
    foreach ($m in $d.MasterPages) { while ($m.Shapes.Count -gt 0) { $m.Shapes.Item(1).Delete() } }
    # (msoTextEffectShape: 2 stop, 3 triangle up, 5 chevron up, 6 chevron down, 7 ring inside,
    # 8 ring outside, 31 deflate-inflate, 32 deflate-inflate-deflate)
    $y = 30.0
    foreach ($shape in 2, 5, 6, 3, 7, 8, 31, 32) {
        $s = $p.Shapes.AddTextEffect(1, "Shape $shape words", 'Arial Black', 36, 0, 0, [double]60, [double]$y)
        $s.Width = 360; $s.Height = 80
        try { $s.TextEffect.PresetShape = $shape } catch { Write-Host "shape $shape : $($_.Exception.Message)" }
        $s.Fill.ForeColor.RGB = 0x804000
        Write-Host "shape $shape reads back $($s.TextEffect.PresetShape) autoshape $($s.AutoShapeType)"
        $y += 98
    }
    $d.Save(); $d.Close(); Write-Host 'saved probe-wordart2'
}
finally {
    $app.Quit()
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
