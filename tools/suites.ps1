# Runs the automated test suites (tools/*test.js) in the debug build, one after another, quietly
# (test windows on the second monitor, no focus; see tools/runtest.ps1). From any folder:
#   powershell -File tools\suites.ps1              (all of them)
#   powershell -File tools\suites.ps1 booktest pdftest
# Prints each suite's FAIL and SUMMARY lines; full logs in out\log-<suite>.txt. Needs the sample
# publications in samples\ (not in the repository) and `cargo build -p openpub` first.
Set-Location (Split-Path -Parent $PSScriptRoot)
New-Item -ItemType Directory -Force out | Out-Null
$tests = @(
  @('samples\year7-booklet.pub', 'edittest', 240),
  @('samples\probe\probe-wrap.pub', 'wraptest', 120),
  @('samples\Worksheet_8.pub', 'extratest', 150),
  @('samples\Worksheet_8.pub', 'findtest', 150),
  @('samples\Worksheet_8.pub', 'pagetest', 150),
  @('samples\Worksheet_8.pub', 'filetest', 150),
  @('out\hostile.opub', 'sectest', 150),
  @('samples\Worksheet_8.pub', 'safetytest', 120),
  @('samples\probe\probe-linked.pub', 'linktest', 120),
  @('samples\Worksheet_8.pub', 'texttest', 150),
  @('samples\Worksheet_8.pub', 'drawtest', 150),
  @('samples\Worksheet_8.pub', 'helptest', 150),
  @('samples\Worksheet_8.pub', 'booktest', 120),
  @('samples\probe\probe-shapes.pub', 'bordertest', 120),
  @('samples\Worksheet_8.pub', 'gaptest', 120),
  @('samples\Cymru Textbook (1) 9 and 10.pub', 'holetest', 240),
  @('samples\Worksheet_8.pub', 'a11ytest', 200),
  @('samples\year7-booklet.pub', 'pdftest', 300),
  @('samples\Worksheet_8.pub', 'sharetest', 120),
  @('samples\Worksheet_8.pub', 'converttest', 300),
  @('samples\Cymru Textbook (1).pub', 'splittest', 300),
  @('samples\probe\probe-shapes.pub', 'shadowtest', 150),
  @('samples\Worksheet_8.pub', 'chaintest', 150),
  @('samples\Worksheet_8.pub', 'symtest', 150),
  @('samples\Worksheet_8.pub', 'wrapuitest', 150),
  @('samples\Worksheet_8.pub', 'painttest', 150),
  @('samples\Worksheet_8.pub', 'checktest', 150),
  @('samples\Worksheet_8.pub', 'clicktest', 120),
  @('samples\year7-booklet.pub', 'smalltest', 150),
  @('app\fixtures\0.3.47.opub', 'oldfilestest', 150),
  @('samples\year7-booklet.pub', 'screentest', 240),
  @('samples\Worksheet_8.pub', 'easetest', 240),
  @('samples\Worksheet_8.pub', 'pastetest', 300),
  # (cliptest2 pastes, in another window, what cliptest copied: keep them together, in this order)
  @('samples\Worksheet_8.pub', 'pictest', 300),
  @('samples\Worksheet_8.pub', 'sametest', 300),
  @('samples\probe\probe-compat.pub', 'compattest', 300),
  @('samples\Worksheet_8.pub', 'styletest', 240),
  @('samples\probe\probe-styles.pub', 'pubstyletest', 120),
  @('samples\Worksheet_8.pub', 'guidetest', 150),
  @('samples\Worksheet_8.pub', 'templatetest', 150),
  @('samples\Worksheet_8.pub', 'hftest', 150),
  @('samples\Worksheet_8.pub', 'mastertest', 150),
  @('samples\probe\probe-more.pub', 'droptest', 120),
  @('samples\Worksheet_8.pub', 'fittest', 90),
  @('samples\probe\probe-compat.pub', 'likepubtest', 60),
  @('samples\Worksheet_8.pub', 'mailtest', 90),
  @('samples\Worksheet_8.pub', 'mergetest', 120),
  @('samples\probe\merge-catalogue.pub', 'mergepubtest', 60),
  @('samples\Worksheet_8.pub', 'wordfiletest', 90),
  @('samples\Worksheet_8.pub', 'fixtest', 150),
  @('samples\Worksheet_8.pub', 'qrtest', 150),
  @('samples\Worksheet_8.pub', 'objtest', 150),
  @('samples\Worksheet_8.pub', 'postertest', 150),
  @('samples\Worksheet_8.pub', 'keytest', 120),
  @('samples\Worksheet_8.pub', 'designtest', 150),
  @('samples\Worksheet_8.pub', 'partstest', 120),
  @('samples\Worksheet_8.pub', 'schemetest', 150),
  @('samples\Worksheet_8.pub', 'ownparttest', 120),
  @('samples\Worksheet_8.pub', 'framestest', 120),
  @('samples\Worksheet_8.pub', 'tabletest', 120),
  @('samples\Worksheet_8.pub', 'spelltest', 120),
  @('samples\Worksheet_8.pub', 'caltest', 120),
  @('samples\Worksheet_8.pub', 'realtext', 150),
  @('samples\Worksheet_8.pub', 'realobj', 150),
  @('samples\Worksheet_8.pub', 'realui', 150),
  @('samples\Worksheet_8.pub', 'realpages', 150),
  @('samples\Worksheet_8.pub', 'realpark', 150),
  @('samples\probe\probe-scratch.pub', 'parktest', 60),
  @('samples\probe\probe-sections.pub', 'sectiontest', 150),
  @('samples\probe\probe-links.pub', 'objlinktest', 120),
  @('samples\probe\probe-curves.pub', 'lookstest', 150),
  @('samples\probe\probe-solid.pub', 'solidtest', 150),
  @('samples\probe\probe-solidline.pub', 'solidlinetest', 150),
  @('samples\probe\probe-glow.pub', 'glowtest', 150),
  @('samples\probe\probe-letters.pub', 'lettertest', 150),
  @('samples\Worksheet_8.pub', 'filltest', 150),
  @('samples\probe\probe-forms.pub', 'formtest', 60),
  @('samples\Worksheet_8.pub', 'tagtest', 90),
  @('samples\Worksheet_8.pub', 'tidytest', 90),
  @('samples\Worksheet_8.pub', 'optiontest', 120),
  @('samples\Worksheet_8.pub', 'correcttest', 120),
  @('samples\Worksheet_8.pub', 'hometest', 120),
  @('samples\Worksheet_8.pub', 'inserttest', 120),
  @('samples\Worksheet_8.pub', 'backtest', 120),
  @('samples\Worksheet_8.pub', 'pgbordertest', 120),
  @('samples\Worksheet_8.pub', 'controltest', 120),
  @('samples\Worksheet_8.pub', 'controltest2', 120),
  @('samples\Worksheet_8.pub', 'controltest3', 120),
  @('samples\Worksheet_8.pub', 'controltest4', 120),
  @('samples\Worksheet_8.pub', 'controltest5', 120),
  @('samples\Worksheet_8.pub', 'controltest6', 120),
  @('samples\Worksheet_8.pub', 'controltest7', 120),
  @('samples\Worksheet_8.pub', 'controltest8', 120),
  @('samples\Worksheet_8.pub', 'controltest9', 120),
  @('samples\Worksheet_8.pub', 'controltest10', 120),
  @('samples\Worksheet_8.pub', 'controltest11', 120),
  @('samples\Worksheet_8.pub', 'controltest12', 120),
  @('samples\Worksheet_8.pub', 'controltest13', 150),
  @('samples\Worksheet_8.pub', 'shrinktest', 150),
  @('samples\Worksheet_8.pub', 'wordfxtest', 150),
  @('samples\Worksheet_8.pub', 'membertest', 150),
  @('samples\Worksheet_8.pub', 'copyouttest', 150),
  @('samples\Worksheet_8.pub', 'cellturntest', 150),
  @('samples\Worksheet_8.pub', 'dropbesidetest', 150),
  @('samples\Worksheet_8.pub', 'glitchtest', 120),
  @('samples\Worksheet_8.pub', 'glitchtest2', 120),
  @('samples\Worksheet_8.pub', 'glitchtest3', 120),
  @('samples\Worksheet_8.pub', 'glitchtest4', 150),
  @('samples\Worksheet_8.pub', 'glitchtest5', 150),
  @('samples\Worksheet_8.pub', 'glitchtest6', 120),
  @('samples\Worksheet_8.pub', 'glitchtest7', 180),
  @('samples\Worksheet_8.pub', 'glitchtest8', 180),
  @('samples\Worksheet_8.pub', 'glitchtest9', 180),
  @('samples\Worksheet_8.pub', 'handletest', 120),
  @('samples\Worksheet_8.pub', 'mail2test', 120),
  @('samples\Worksheet_8.pub', 'minitest', 150),
  @('samples\Worksheet_8.pub', 'viewtest', 150),
  @('samples\probe\probe-finer.pub', 'finetest', 60),
  @('samples\probe\probe-cells.pub', 'celltest', 90),
  @('samples\probe\guide-a4.pub', 'losttest', 90),
  @('samples\probe\probe-frames.pub', 'framestest2', 60),
  @('samples\probe\probe-number-uroman7.pub', 'numdatetest', 150),
  @('samples\Worksheet_8.pub', 'cliptest', 240),
  @('samples\year7-booklet.pub', 'cliptest2', 240)
)
# (not $want: a suite may use that name)
$only = @($args)
foreach ($t in $tests) {
  if ($only.Count -and $only -notcontains $t[1]) { continue }
  "== $($t[1])"
  if ($t[1] -eq 'sectest' -and -not (Test-Path out\hostile.opub)) { python tools\make-hostile-opub.py out\hostile.opub | Out-Null }
  if ($t[1] -eq 'oldfilestest') {
    Remove-Item out\newer-copy.opub -ErrorAction SilentlyContinue
    python tools\make-newer-opub.py app\fixtures\0.3.47.opub out\newer.opub | Out-Null
  }
  if ($t[1] -eq 'pdftest') { Remove-Item out\pdf-y7.pdf, out\pdfbook-y7.pdf -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'objlinktest') { Remove-Item out\objlink.pdf, out\objlink.docx, out\objlink-same.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'lookstest') { Remove-Item out\looks.docx, out\looks-same.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'solidtest') { Remove-Item out\solid.docx, out\solid-same.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'celltest') { Remove-Item out\cells.docx, out\cells-same.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'tagtest') { Remove-Item out\tags.pdf -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'filltest') { Remove-Item out\fill.docx, out\fill-same.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'lettertest') { Remove-Item out\letters.docx, out\letters-same.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'glowtest') { Remove-Item out\glow.docx, out\glow-same.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'handletest') { Remove-Item out\handles.pdf, out\handles.docx, out\handles-same.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'solidlinetest') { Remove-Item out\solidline.docx, out\solidline-same.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'sectiontest') { Remove-Item out\sections.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'parktest') { Remove-Item out\park.pdf -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'splittest') { Remove-Item out\pdf-cymru.pdf -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'wrapuitest') { Remove-Item out\wrap-*.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'gaptest') { Remove-Item out\gap-picshape.docx, out\gap-links.pdf -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'pastetest') { Remove-Item out\paste-look.docx, out\paste-look.pdf -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'sametest') { Remove-Item out\same-look.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'numdatetest') { Remove-Item out\numdate.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'postertest') { Remove-Item out\poster.pdf, out\poster-page.pdf -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'qrtest') { Remove-Item out\qr-page.png -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'styletest') { Remove-Item out\style.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'framestest') { Remove-Item out\frames*.docx -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'compattest') { Remove-Item out\compat.docx, out\compat-same.docx, out\compat.pdf -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'pictest') { Remove-Item out\pic-look.docx, out\pic-pages.docx -ErrorAction SilentlyContinue; Remove-Item -Recurse -Force out\pagepics -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'converttest') {
    Remove-Item -Recurse -Force out\conv -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force 'out\conv\src\Year 7', out\conv\empty | Out-Null
    Copy-Item samples\Worksheet_8.pub out\conv\src\
    Copy-Item 'samples\Naked Mole Rat Article.pub' 'out\conv\src\Year 7\'
    [IO.File]::WriteAllBytes("$PWD\out\conv\src\damaged.pub", [byte[]](1..3000 | ForEach-Object { $_ % 251 }))
  }
  if ($t[1] -eq 'sharetest') { Remove-Item out\share-poster*.opub -ErrorAction SilentlyContinue }
  # (smalltest: a window the size of the school test PC's 1024x768 screen)
  $size = $env:OPENPUB_TEST_SIZE
  # (a run in a small window has a log of its own, so that both can run at once)
  $small = if ($size) { '-small' } else { '' }
  if ($t[1] -eq 'smalltest') { $env:OPENPUB_TEST_SIZE = '1024,700' }
  # (ownparttest: no parts yet, and a school template folder to share them in)
  if ($t[1] -eq 'ownparttest') {
    Remove-Item -Recurse -Force out\parts-test, out\school-parts -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force out\school-parts | Out-Null
    $env:OPENPUB_TEMPLATES = "$PWD\out\school-parts"
  }
  # (templatetest: a school template folder with two publications, one in a folder inside it)
  if ($t[1] -eq 'templatetest') {
    Remove-Item -Recurse -Force out\school-templates -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force out\school-templates\Old | Out-Null
    Copy-Item app\fixtures\0.3.47.opub 'out\school-templates\School newsletter.opub'
    Copy-Item app\fixtures\0.3.47.opub 'out\school-templates\Old\Last year.opub'
    Set-Content out\school-templates\notes.txt 'not a publication'
    $env:OPENPUB_TEMPLATES = "$PWD\out\school-templates"
  }
  # (controltest13: recent files, pins, templates and unsaved work of its own, never the person's)
  if ($t[1] -eq 'controltest13') {
    Remove-Item -Recurse -Force out\own-test, out\templates-test, out\ct13 -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force out\own-test, out\ct13 | Out-Null
    python tools\make-unsaved.py out\own-test
    $env:OPENPUB_TEST_OWN = "$PWD\out\own-test"
  }
  # (copied objects: a folder for each suite - but cliptest2 pastes what cliptest copied)
  if ($t[1] -like 'cliptest*') { Remove-Item env:OPENPUB_TEST_CLIP -ErrorAction SilentlyContinue } else { $env:OPENPUB_TEST_CLIP = $t[1] }
  & "$PSScriptRoot\runtest.ps1" -File $t[0] -Script "tools\$($t[1]).js" -Log "out\log-$($t[1])$small.txt" -Timeout $t[2] | Select-String 'FAIL|SUMMARY|TIMEOUT' | ForEach-Object { $_.Line.Substring(0, [Math]::Min(220, $_.Line.Length)) }
  Remove-Item env:OPENPUB_TEMPLATES, env:OPENPUB_TEST_OWN, env:OPENPUB_TEST_CLIP -ErrorAction SilentlyContinue
  if ($size) { $env:OPENPUB_TEST_SIZE = $size } else { Remove-Item env:OPENPUB_TEST_SIZE -ErrorAction SilentlyContinue }
  if ($t[1] -eq 'pdftest') {
    $f = Get-Item out\pdf-y7.pdf -ErrorAction SilentlyContinue
    if ($f -and $f.Length -lt 5MB) { '[runner] OK   the PDF is ' + [math]::Round($f.Length / 1MB, 1) + ' MB' } else { '[runner] FAIL the PDF is missing or too big' }
    if (Test-Path out\pdfbook-y7.pdf) {
      python tools\bookpdf.py out\pdfbook-y7.pdf out\pdf-y7.pdf | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[bookpdf] ' + $_.Line }
    } else { '[runner] FAIL the PDF booklet is missing' }
  }
  # (what the Word documents these two wrote hold)
  if ($t[1] -eq 'gaptest') {
    python tools\docx-inside.py picshape out\gap-picshape.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line }
    python tools\pdflinks.py out\gap-links.pdf https://example.org/openpub-test | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[pdflinks] ' + $_.Line }
  }
  # (the Word document that looks the same, which sametest wrote: every line a paragraph of its own)
  if ($t[1] -eq 'sametest') { python tools\docx-inside.py same out\same-look.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  # (frames and captions in both kinds of Word document)
  if ($t[1] -eq 'framestest') { foreach ($f in 'frames', 'frames-same') { python tools\docx-inside.py frames "out\$f.docx" | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } } }
  # (the see-through picture in the Word document, and the pictures of the pages, that pictest wrote)
  if ($t[1] -eq 'pictest') {
    python tools\docx-inside.py piclook out\pic-look.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line }
    $n = (Select-String -Path "out\log-pictest$small.txt" -Pattern 'PAGES (\d+)' | Select-Object -Last 1).Matches.Groups[1].Value
    python tools\pagepics.py out\pagepics Worksheet_8 $n | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[pagepics] ' + $_.Line }
    python tools\docx-inside.py pagepics out\pic-pages.docx $n | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line }
  }
  # (what is parked beside the pages is not printed, and makes no page more)
  if ($t[1] -eq 'parktest') {
    $n = (Select-String -Path "out\log-parktest$small.txt" -Pattern 'PAGES (\d+)' | Select-Object -Last 1).Matches.Groups[1].Value
    python tools\parkpdf.py out\park.pdf $n 'Right of page one' 'Made on the scratch area' | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[parkpdf] ' + $_.Line }
  }
  # (the page numbers' style and start, in the Word document numdatetest wrote)
  if ($t[1] -eq 'numdatetest') { python tools\docx-inside.py numbers out\numdate.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  # (sections in the Word document sectiontest wrote)
  if ($t[1] -eq 'sectiontest') { python tools\docx-inside.py sections out\sections.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  # (links to pages: in the PDF as in Publisher's own, in the Word documents to bookmarks)
  if ($t[1] -eq 'objlinktest') {
    python tools\pdfpagelinks.py out\objlink.pdf samples\probe\probe-links.pdf | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[pdflinks] ' + $_.Line }
    python tools\docx-inside.py pagelinks out\objlink.docx out\objlink-same.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line }
  }
  # (soft edges and reflections are Word's own; curved WordArt a picture where it must look the same)
  if ($t[1] -eq 'solidtest') { python tools\docx-inside.py solid out\solid.docx out\solid-same.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  if ($t[1] -eq 'celltest') { python tools\docx-inside.py cells out\cells.docx out\cells-same.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  if ($t[1] -eq 'tagtest') { $env:PYTHONIOENCODING = 'utf-8'; python tools\pdftags.py --check out\tags.pdf | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[pdftags] ' + $_.Line } }
  if ($t[1] -eq 'filltest') { python tools\docx-inside.py fill out\fill.docx out\fill-same.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  if ($t[1] -eq 'lettertest') { python tools\docx-inside.py letters out\letters.docx out\letters-same.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  if ($t[1] -eq 'glowtest') { python tools\docx-inside.py glow out\glow.docx out\glow-same.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  if ($t[1] -eq 'solidlinetest') { python tools\docx-inside.py solidline out\solidline.docx out\solidline-same.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  if ($t[1] -eq 'lookstest') { python tools\docx-inside.py looks out\looks.docx out\looks-same.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  # (the poster's sheets put together, against the page)
  if ($t[1] -eq 'postertest') { python tools\posterpdf.py out\poster.pdf out\poster-page.pdf 2 2 --save out\poster-glued.png | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[posterpdf] ' + $_.Line } }
  # (the QR code on the page qrtest made, read as a phone would)
  if ($t[1] -eq 'qrtest') { python tools\qrread.py out\qr-page.png https://www.example.org/openpub-qr | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[qrread] ' + $_.Line } }
  # (paragraphs in a style are in Word's own styles, in what styletest wrote)
  if ($t[1] -eq 'styletest') { python tools\docx-inside.py styles out\style.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  # (links, kinds of underline and leaders read from a Publisher file, in what compattest wrote)
  if ($t[1] -eq 'compattest') {
    python tools\docx-inside.py compat out\compat.docx out\compat-same.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line }
    python tools\pdflinks.py out\compat.pdf https://www.example.org/words mailto:office@example.org https://www.example.org/shape https://www.example.org/picture | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[pdflinks] ' + $_.Line }
  }
  # (linked and highlighted words in the Word document and the PDF that pastetest wrote)
  if ($t[1] -eq 'pastetest') {
    python tools\docx-inside.py textlook out\paste-look.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line }
    python tools\pdflinks.py out\paste-look.pdf https://www.example.org/words https://example.org/object | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[pdflinks] ' + $_.Line }
  }
  if ($t[1] -eq 'wrapuitest') { python tools\docx-inside.py wrap out\wrap-square.docx out\wrap-front.docx | Select-String 'FAIL|SUMMARY' | ForEach-Object { '[docx] ' + $_.Line } }
  if ($t[1] -eq 'splittest') {
    $f = Get-Item out\pdf-cymru.pdf -ErrorAction SilentlyContinue
    if ($f -and $f.Length -lt 14MB) { '[runner] OK   the Cymru PDF is ' + [math]::Round($f.Length / 1MB, 1) + ' MB (16.5 before)' } else { '[runner] FAIL the Cymru PDF is missing or too big' }
  }
  if ($t[1] -eq 'converttest') {
    $made = @('word\Worksheet_8.docx', 'word\Year 7\Naked Mole Rat Article.docx', 'word\openpub-convert.log', 'pdf\Worksheet_8.pdf', 'pdf\Year 7\Naked Mole Rat Article.pdf', 'opub\Naked Mole Rat Article.opub')
    $missing = @($made | Where-Object { -not (Test-Path "out\conv\$_") -or (Get-Item "out\conv\$_").Length -lt 500 })
    $extra = @(Get-ChildItem -Recurse out\conv\src -File | Where-Object { $_.Extension -ne '.pub' })
    if (-not $missing.Count -and -not $extra.Count) { '[runner] OK   the converted files are there, and nothing was added to the source folder' } else { "[runner] FAIL missing: $missing; added to the source: $($extra.Name)" }
  }
}
