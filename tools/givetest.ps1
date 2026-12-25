# What other programs get of a copy made in OpenPub (0.4.19): the real clipboard, the real Word and
# PowerPoint - in a window station of their own, so that the person's clipboard is never touched.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\givetest.ps1
# 1. OpenPub copies objects of every kind (tools\givetest.js); each copy is saved as it lies on the
#    clipboard (out\give\). 2. Each is put back on it and pasted into Word and PowerPoint.
param([string]$Part = '')
if (-not $Part) {
  Remove-Item out\give\* -ErrorAction SilentlyContinue; New-Item -ItemType Directory -Force out\give | Out-Null
  foreach ($p in 'copy', 'word', 'ppt') { powershell -NoProfile -ExecutionPolicy Bypass -File tools\clipstation.ps1 -Command "powershell -NoProfile -STA -ExecutionPolicy Bypass -File tools\givetest.ps1 -Part $p" -Log "out\give\$p.txt" -Timeout 70 }
  exit
}
Add-Type -TypeDefinition @'
using System; using System.IO; using System.Text; using System.Runtime.InteropServices;
public static class C {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32")] public static extern uint GetClipboardSequenceNumber();
  [DllImport("user32")] static extern bool OpenClipboard(IntPtr h);
  [DllImport("user32")] static extern bool EmptyClipboard();
  [DllImport("user32")] static extern bool CloseClipboard();
  [DllImport("user32")] static extern IntPtr GetClipboardData(uint f);
  [DllImport("user32")] static extern IntPtr SetClipboardData(uint f, IntPtr h);
  [DllImport("user32", CharSet=CharSet.Unicode)] static extern uint RegisterClipboardFormatW(string s);
  [DllImport("kernel32")] static extern IntPtr GlobalAlloc(uint f, UIntPtr n);
  [DllImport("kernel32")] static extern IntPtr GlobalLock(IntPtr h);
  [DllImport("kernel32")] static extern bool GlobalUnlock(IntPtr h);
  [DllImport("kernel32")] static extern UIntPtr GlobalSize(IntPtr h);
  [DllImport("user32")] static extern IntPtr GetProcessWindowStation();
  [DllImport("user32", CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder b, int n, out int need);
  static readonly string[] Names = { "13", "HTML Format", "PNG", "8" };
  public static string Station() { var b = new StringBuilder(128); int n; GetUserObjectInformation(GetProcessWindowStation(), 2, b, 256, out n); return b.ToString(); }
  public static int Count(int pid) { int n = 0; EnumWindows((h, l) => { int q; GetWindowThreadProcessId(h, out q); if (q == pid) n++; return true; }, IntPtr.Zero); return n; }
  static uint Id(string s) { uint f; return uint.TryParse(s, out f) ? f : RegisterClipboardFormatW(s); }
  static void Open() { for (int i = 0; i < 40; i++) { if (OpenClipboard(IntPtr.Zero)) return; System.Threading.Thread.Sleep(25); } throw new Exception("clipboard busy"); }
  public static string Save(string stem) {
    var got = ""; Open();
    foreach (var s in Names) { IntPtr h = GetClipboardData(Id(s)); if (h == IntPtr.Zero) continue; int n = (int)GlobalSize(h); var b = new byte[n]; IntPtr p = GlobalLock(h); Marshal.Copy(p, b, 0, n); GlobalUnlock(h); File.WriteAllBytes(stem + "." + s.Replace(" ", ""), b); got += s + " " + n + "; "; }
    CloseClipboard(); return got;
  }
  public static void Load(string stem) {
    Open(); EmptyClipboard();
    foreach (var s in Names) { var f = stem + "." + s.Replace(" ", ""); if (!File.Exists(f)) continue; var b = File.ReadAllBytes(f); IntPtr h = GlobalAlloc(2, (UIntPtr)(uint)b.Length), p = GlobalLock(h); Marshal.Copy(b, 0, p, b.Length); GlobalUnlock(h); SetClipboardData(Id(s), h); }
    CloseClipboard();
  }
}
'@
if ([C]::Station() -eq 'WinSta0') { 'Not here: run it without -Part.'; exit 1 }
$dir = Join-Path (Get-Location).ProviderPath 'out\give'
if ($Part -eq 'copy') {
  $env:OPENPUB_TEST_POS = '20,20'
  $p = Start-Process powershell -PassThru -NoNewWindow -RedirectStandardOutput out\give\run.txt -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools\runtest.ps1', '-File', 'samples\Worksheet_8.pub', '-Script', 'tools\givetest.js', '-Log', 'out\give\log.txt', '-Timeout', '45'
  $was = [C]::GetClipboardSequenceNumber(); $n = 0; $still = 0; $last = $was
  while (-not $p.HasExited) {
    Start-Sleep -Milliseconds 100
    $now = [C]::GetClipboardSequenceNumber()
    if ($now -ne $last) { $last = $now; $still = 0 } elseif ($now -ne $was) { $still++; if ($still -ge 6) { $n++; "$n $([C]::Save("$dir\$n"))"; $was = $now } }
  }
  Get-Content out\give\log.txt | Where-Object { $_ -match 'CASE|FAIL|TIMEOUT|passed|failed' }
  exit
}
$exe = if ($Part -eq 'word') { 'WINWORD' } else { 'POWERPNT' }
if (Get-Process $exe -ErrorAction SilentlyContinue) { "$exe is open on this computer: not started"; exit 1 }
$path = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe.EXE").'(default)'
$p = Start-Process $path -ArgumentList '/Automation', '-Embedding' -PassThru
for ($i = 0; $i -lt 80 -and [C]::Count($p.Id) -lt 3; $i++) { Start-Sleep -Milliseconds 250 }
$p.WaitForInputIdle(8000) | Out-Null; Start-Sleep -Milliseconds 1500
$app = New-Object -ComObject $(if ($Part -eq 'word') { 'Word.Application' } else { 'PowerPoint.Application' })
# (only the one started here may be told to paste: any other has the person's clipboard)
$all = @(Get-Process $exe); if ($all.Count -ne 1 -or $all[0].Id -ne $p.Id -or [C]::Count($p.Id) -eq 0) { 'not the only one: stop (is the computer busy?)'; try { $app.Quit() } catch {}; if (-not $p.HasExited) { $p.Kill() }; exit 1 } # (none was open before: the other was started for this)
$count = @(Get-ChildItem $dir -Filter '*.13').Count + 0; $ids = Get-ChildItem $dir | Where-Object { $_.Name -match '^(\d+)\.' } | ForEach-Object { [int]($_.Name -split '\.')[0] } | Sort-Object -Unique
try {
  if ($Part -eq 'word') {
    $app.DisplayAlerts = 0; $d = $app.Documents.Add()
    foreach ($k in $ids) {
      [C]::Load("$dir\$k"); $a = $d.InlineShapes.Count; $b = $d.Tables.Count; $c = $d.Content.End
      $t = Get-Date; $app.Selection.EndKey(6) | Out-Null
      try { $app.Selection.Paste(); $r = "pictures $($d.InlineShapes.Count - $a) tables $($d.Tables.Count - $b)"; if ($d.InlineShapes.Count -gt $a) { $s = $d.InlineShapes.Item($d.InlineShapes.Count); $r += " size $([Math]::Round($s.Width, 1)) x $([Math]::Round($s.Height, 1)) says '$($s.AlternativeText)'" } else { $r += " words '$($d.Range($c - 1, $d.Content.End).Text -replace '[\r\a]+', '|')'" } } catch { $r = "no: $($_.Exception.Message)" }
      "word $k $r $([int]((Get-Date) - $t).TotalMilliseconds) ms"
      $app.Selection.EndKey(6) | Out-Null; $app.Selection.TypeParagraph()
    }
    $d.SaveAs2("$dir\word.docx", 16); $d.ExportAsFixedFormat("$dir\word.pdf", 17); $d.Close($false)
  } else {
    $app.Visible = -1; $q = $app.Presentations.Add(-1)
    foreach ($k in $ids) {
      [C]::Load("$dir\$k"); $s = $q.Slides.Add($q.Slides.Count + 1, 12); $app.ActiveWindow.View.GotoSlide($s.SlideIndex); Start-Sleep -Milliseconds 150
      $t = Get-Date; try { [void]$app.ActiveWindow.View.Paste(); $r = ''; foreach ($x in $s.Shapes) { $r += "type $($x.Type) $([Math]::Round($x.Width, 1)) x $([Math]::Round($x.Height, 1)) says '$($x.AlternativeText)' "; if ($x.HasTextFrame) { $r += "words '$($x.TextFrame.TextRange.Text -replace '\r', '|')' " } } } catch { $r = "no: $($_.Exception.Message)" }
      "ppt $k $r $([int]((Get-Date) - $t).TotalMilliseconds) ms"
    }
    $q.SaveAs("$dir\ppt.pptx"); $q.SaveAs("$dir\ppt.pdf", 32); $q.Saved = -1; $q.Close()
  }
} finally { try { $app.Quit() } catch {}; Start-Sleep -Milliseconds 800; if (-not $p.HasExited) { $p.Kill() } }
