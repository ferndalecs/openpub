param([string]$Out = 'out\shown.jsonl', [string[]]$Files = @())
# Runs tools/showntext.js over the samples (quietly, see runtest.ps1) and compares the text each
# box shows with Publisher's: tools/showntext-vs-publisher.py. From the openpub folder:
#   powershell -File tools\showntext.ps1
Set-Location (Split-Path -Parent $PSScriptRoot)
if (-not $Files.Count) {
  $Files = @('samples\year7-booklet.pub', 'samples\Cymru Textbook (1) 9 and 10.pub', 'samples\Gweithgareddau Ein Byd (003).pub',
    'samples\worksheet_5.pub', 'samples\Worksheet_7.pub', 'samples\Worksheet_8.pub', 'samples\christmas wordgame sheet.pub',
    'samples\Naked Mole Rat Article.pub', 'samples\Flyer 2015.pub', 'samples\Publication1.pub',
    'samples\Appendix 4 - Flowchart for schools - Suspected or confirmed cases.pub')
}
if (Test-Path $Out) { Remove-Item $Out }
foreach ($f in $Files) {
  & "$PSScriptRoot\runtest.ps1" -File $f -Script 'tools\showntext.js' -Log 'out\log-showntext.txt' -Timeout 400 | Select-String 'SHOWN |ERROR|TIMEOUT' | ForEach-Object {
    if ($_.Line -match '^\[page\] SHOWN ') { $_.Line -replace '^\[page\] SHOWN ', '' | Add-Content -Encoding utf8 $Out } else { "$f : $($_.Line)" }
  }
}
python tools\showntext-vs-publisher.py $Out
