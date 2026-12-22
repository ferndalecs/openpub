# Twelfth Publisher test publication: header, footer and page numbers as Publisher makes them.
# Prints where Publisher puts them. Usage: powershell -File tools\makeprobe12.ps1 -Out samples\probe
param([string]$Out = 'samples\probe', [string]$Base = (Join-Path $PSScriptRoot '..\samples\Worksheet_8.pub'))
$ErrorActionPreference = 'Stop'
$Out = (Resolve-Path $Out).Path
$app = New-Object -ComObject Publisher.Application
$base = (Resolve-Path -LiteralPath $Base).Path
try {
    $path = Join-Path $Out 'probe-headers.pub'
    Copy-Item $base $path -Force
    $d = $app.Open($path, $false, $false, 3)
    while ($d.Pages.Count -gt 1) { $d.Pages.Item($d.Pages.Count).Delete() }
    $p = $d.Pages.Item(1)
    while ($p.Shapes.Count -gt 0) { $p.Shapes.Item(1).Delete() }
    foreach ($m in $d.MasterPages) { while ($m.Shapes.Count -gt 0) { $m.Shapes.Item(1).Delete() } }
    [void]$d.Pages.Add(2, 1)
    $m = $d.MasterPages.Item(1)
    Write-Host "page $($d.PageSetup.PageWidth) x $($d.PageSetup.PageHeight) margins L $($d.LayoutGuides.MarginLeft) T $($d.LayoutGuides.MarginTop) R $($d.LayoutGuides.MarginRight) B $($d.LayoutGuides.MarginBottom) mirror $($d.LayoutGuides.MirrorGuides)"
    foreach ($n in 'Header', 'Footer') {
        $hf = $m.$n
        $hf.TextRange.Text = "$n words"
        if ($n -eq 'Footer') { [void]$hf.TextRange.InsertAfter("`t").InsertPageNumber(1) }
        $s = $hf.TextRange.ContainingObject
        $f = $s.TextFrame
        Write-Host "$n name '$($s.Name)' x $($s.Left) y $($s.Top) w $($s.Width) h $($s.Height) valign $($f.VerticalTextAlignment) margins $($f.MarginLeft) $($f.MarginTop) $($f.MarginRight) $($f.MarginBottom) font $($hf.TextRange.Font.Name) size $($hf.TextRange.Font.Size) align $($hf.TextRange.ParagraphFormat.Alignment) tabs $($hf.TextRange.ParagraphFormat.Tabs.Count) autofit $($f.AutoFitText)"
        for ($i = 1; $i -le $hf.TextRange.ParagraphFormat.Tabs.Count; $i++) { $t = $hf.TextRange.ParagraphFormat.Tabs.Item($i); Write-Host "   tab $($t.Position) align $($t.Alignment)" }
    }
    Write-Host "footer reads '$($m.Footer.TextRange.Text)'"
    $p = $d.Pages.Item(1)
    $p.IgnoreMaster = $true
    Write-Host "page 1 ignoremaster $($p.IgnoreMaster)"
    $p.IgnoreMaster = $false
    $d.Save(); $d.Close(); Write-Host 'saved probe-headers'
}
finally {
    $app.Quit()
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
