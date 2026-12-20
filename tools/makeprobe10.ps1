# Tenth Publisher test publication: things for the compatibility phase.
#   page 1: every underline style
#   page 2: tab stops with leaders (dots, dashes, line, bullets)
#   page 3: text boxes with their text turned, and a date field
#   page 4: links (on an object, on words) and pictures made faint, grey or recoloured
# Usage: powershell -File tools\makeprobe10.ps1 -Out samples\probe -Picture out\p3\pic.png
# -Base: any existing one-page A4 publication, copied as the starting point.
param([string]$Out = 'samples\probe', [string]$Picture = 'out\p3\pic.png', [string]$Base = (Join-Path $PSScriptRoot '..\samples\Worksheet_8.pub'))
$ErrorActionPreference = 'Stop'
$Out = (Resolve-Path $Out).Path
$Picture = (Resolve-Path $Picture).Path
$app = New-Object -ComObject Publisher.Application
$base = (Resolve-Path -LiteralPath $Base).Path

function Box($p, [double]$x, [double]$y, [double]$w, [double]$h, [string]$text, [single]$size = 12) {
    $s = $p.Shapes.AddTextbox(1, $x, $y, $w, $h)
    $s.TextFrame.TextRange.Text = $text
    $s.TextFrame.TextRange.Font.Name = 'Arial'
    $s.TextFrame.TextRange.Font.Size = $size
    return $s
}

try {
    $path = Join-Path $Out 'probe-compat.pub'
    Copy-Item $base $path -Force
    $d = $app.Open($path, $false, $false, 3)
    while ($d.Pages.Count -gt 1) { $d.Pages.Item($d.Pages.Count).Delete() }
    $p = $d.Pages.Item(1)
    while ($p.Shapes.Count -gt 0) { $p.Shapes.Item(1).Delete() }
    foreach ($m in $d.MasterPages) { while ($m.Shapes.Count -gt 0) { $m.Shapes.Item(1).Delete() } }
    for ($i = 1; $i -lt 4; $i++) { [void]$d.Pages.Add(1, $i) }

    # ---- page 1: underline styles
    $p = $d.Pages.Item(1)
    $names = @('None', 'Single', 'WordsOnly', 'Double', 'Dotted', 'Thick', 'Dash', 'DotDash', 'DotDotDash', 'Wavy', 'WavyHeavy',
        'DottedHeavy', 'DashHeavy', 'DotDashHeavy', 'DotDotDashHeavy', 'DashLong', 'DashLongHeavy', 'WavyDouble')
    $y = 40.0
    for ($u = 0; $u -lt $names.Count; $u++) {
        $s = Box $p 50 $y 480 34 "Underline $u $($names[$u]) joins some words" 18
        try { $s.TextFrame.TextRange.Font.Underline = $u } catch { Write-Host "underline $u : $($_.Exception.Message)" }
        Write-Host "underline $u reads back $($s.TextFrame.TextRange.Font.Underline)"
        $y += 40
    }

    # ---- page 2: tab stops with leaders
    $p = $d.Pages.Item(2)
    $y = 40.0
    $leaders = @('None', 'Dot', 'Dash', 'Line', 'Bullet')
    for ($l = 0; $l -lt $leaders.Count; $l++) {
        $s = Box $p 50 $y 480 30 "Leader $l $($leaders[$l])`tpage 12" 14
        try { [void]$s.TextFrame.TextRange.ParagraphFormat.Tabs.Add([single]460, 2, $l) } catch { Write-Host "leader $l : $($_.Exception.Message)" }
        $y += 36
    }
    # other alignments with a dotted leader; two stops in one paragraph; bold and bigger text
    $s = Box $p 50 $y 480 30 "Left stop`tafter the dots" 14
    [void]$s.TextFrame.TextRange.ParagraphFormat.Tabs.Add([single]300, 0, 1); $y += 36
    $s = Box $p 50 $y 480 30 "Centre stop`tin the middle" 14
    [void]$s.TextFrame.TextRange.ParagraphFormat.Tabs.Add([single]300, 1, 1); $y += 36
    $s = Box $p 50 $y 480 30 "Decimal stop`t12.50" 14
    [void]$s.TextFrame.TextRange.ParagraphFormat.Tabs.Add([single]300, 3, 1); $y += 36
    $s = Box $p 50 $y 480 30 "Two stops`tdots`tline" 14
    [void]$s.TextFrame.TextRange.ParagraphFormat.Tabs.Add([single]200, 0, 1)
    [void]$s.TextFrame.TextRange.ParagraphFormat.Tabs.Add([single]460, 2, 3); $y += 36
    $s = Box $p 50 $y 480 40 "Big bold`tpage 3" 24
    $s.TextFrame.TextRange.Font.Bold = -1
    [void]$s.TextFrame.TextRange.ParagraphFormat.Tabs.Add([single]460, 2, 1); $y += 50
    $s = Box $p 50 $y 480 30 "Red words`tpage 4" 14
    $s.TextFrame.TextRange.Font.Color.RGB = 255
    [void]$s.TextFrame.TextRange.ParagraphFormat.Tabs.Add([single]460, 2, 1); $y += 36
    # a contents list in one box
    $s = Box $p 50 $y 480 120 "Introduction`t1`rThe water cycle`t4`rRivers and floods`t12`rGlossary`t27" 14
    [void]$s.TextFrame.TextRange.ParagraphFormat.Tabs.Add([single]470, 2, 1); $y += 130
    # a leader with nothing before it (a line to write on)
    $s = Box $p 50 $y 480 30 "Name:`t" 14
    [void]$s.TextFrame.TextRange.ParagraphFormat.Tabs.Add([single]460, 2, 3); $y += 36

    # ---- page 3: turned text and a date field
    $p = $d.Pages.Item(3)
    $x = 50.0
    foreach ($o in 1, 2, 3, 4) {
        $s = Box $p $x 40 90 300 "Orientation $o turned text that runs on for more than one line of the box" 14
        $s.Line.Visible = -1
        try { $s.TextFrame.Orientation = $o } catch { Write-Host "orientation $o : $($_.Exception.Message)" }
        Write-Host "orientation $o reads back $($s.TextFrame.Orientation) size $($s.Width) x $($s.Height)"
        $x += 110
    }
    # turned text in the middle, at the bottom, centred
    $s = Box $p 50 380 120 200 "Turned and centred, in the middle" 14
    $s.Line.Visible = -1
    try { $s.TextFrame.Orientation = 2 } catch {}
    $s.TextFrame.VerticalTextAlignment = 1
    $s.TextFrame.TextRange.ParagraphFormat.Alignment = 2
    $s = Box $p 190 380 120 200 "Turned, at the bottom, on the right" 14
    $s.Line.Visible = -1
    try { $s.TextFrame.Orientation = 2 } catch {}
    $s.TextFrame.VerticalTextAlignment = 2
    $s.TextFrame.TextRange.ParagraphFormat.Alignment = 1
    # a turned heading in a filled shape
    $s = $p.Shapes.AddShape(1, [double]330, [double]380, [double]60, [double]200)
    $s.Fill.ForeColor.RGB = 0x804000
    $s.TextFrame.TextRange.Text = 'SIDE TITLE'
    $s.TextFrame.TextRange.Font.Name = 'Arial'
    $s.TextFrame.TextRange.Font.Size = [single]24
    $s.TextFrame.TextRange.Font.Color.RGB = 0xFFFFFF
    try { $s.TextFrame.Orientation = 2 } catch {}
    # date and time fields
    $s = Box $p 50 620 480 30 'Date field: ' 14
    try { $s.TextFrame.TextRange.InsertAfter('x').InsertDateTime(1, $true) } catch { Write-Host "date field : $($_.Exception.Message)" }
    $s = Box $p 50 660 480 30 'Date as text: ' 14
    try { $s.TextFrame.TextRange.InsertAfter('x').InsertDateTime(1, $false) } catch { Write-Host "date text : $($_.Exception.Message)" }
    $s = Box $p 50 700 480 30 'Long date field: ' 14
    try { $s.TextFrame.TextRange.InsertAfter('x').InsertDateTime(4, $true) } catch { Write-Host "date field 4 : $($_.Exception.Message)" }

    # ---- page 4: links and pictures
    $p = $d.Pages.Item(4)
    $s = Box $p 50 40 480 30 'Some words with a link in the middle of them' 14
    try { [void]$s.TextFrame.TextRange.Characters(17, 6).Hyperlinks.Add($s.TextFrame.TextRange.Characters(17, 6), 'https://www.example.org/words') } catch { Write-Host "text link : $($_.Exception.Message)" }
    $s = Box $p 50 80 480 30 'Write to us at this address' 14
    try { [void]$s.TextFrame.TextRange.Characters(16, 12).Hyperlinks.Add($s.TextFrame.TextRange.Characters(16, 12), 'mailto:office@example.org') } catch { Write-Host "mail link : $($_.Exception.Message)" }
    $s = $p.Shapes.AddShape(1, [double]50, [double]130, [double]120, [double]50)
    try { $s.Hyperlink.Address = 'https://www.example.org/shape' } catch { Write-Host "shape link : $($_.Exception.Message)" }
    $s = $p.Shapes.AddPicture($Picture, 0, -1, [double]200, [double]120, [double]80, [double]60)
    try { $s.Hyperlink.Address = 'https://www.example.org/picture' } catch { Write-Host "picture link : $($_.Exception.Message)" }
    # the same picture: as it is, watermark, grey, black and white, brighter, darker, more and less contrast
    $y = 220.0; $x = 50.0; $n = 0
    $looks = @(
        @{ name = 'as it is' },
        @{ name = 'watermark'; color = 4 },
        @{ name = 'grey'; color = 2 },
        @{ name = 'black and white'; color = 3 },
        @{ name = 'bright 0.7'; bright = 0.7 },
        @{ name = 'bright 0.3'; bright = 0.3 },
        @{ name = 'contrast 0.8'; contrast = 0.8 },
        @{ name = 'contrast 0.2'; contrast = 0.2 },
        @{ name = 'bright 0.85 contrast 0.15'; bright = 0.85; contrast = 0.15 },
        @{ name = 'recolour blue'; recolor = 0xC00000 },
        @{ name = 'see-through 0.5'; transparency = 0.5 }
    )
    foreach ($look in $looks) {
        $s = $p.Shapes.AddPicture($Picture, 0, -1, $x, $y, [double]120, [double]90)
        try {
            if ($look.color) { $s.PictureFormat.ColorType = $look.color }
            if ($look.bright) { $s.PictureFormat.Brightness = [single]$look.bright }
            if ($look.contrast) { $s.PictureFormat.Contrast = [single]$look.contrast }
            if ($look.recolor) { $s.PictureFormat.Recolor($look.recolor, 1) }
            if ($look.transparency) { $s.Fill.Transparency = [single]$look.transparency }
        } catch { Write-Host "$($look.name) : $($_.Exception.Message)" }
        Write-Host "$($look.name): colortype $($s.PictureFormat.ColorType) brightness $($s.PictureFormat.Brightness) contrast $($s.PictureFormat.Contrast)"
        [void](Box $p $x ($y + 92) 120 20 $look.name 9)
        $x += 130; $n++
        if ($n % 4 -eq 0) { $x = 50.0; $y += 125 }
    }
    $d.Save(); $d.Close(); Write-Host 'saved probe-compat'
}
finally {
    $app.Quit()
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
