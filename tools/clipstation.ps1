# Runs a command in a window station of its own. A window station has its own clipboard, so what is
# copied and pasted there never touches what the person at the computer has copied, and no window
# is seen. Prints the command's output (from a file) and its exit code.
#   tools\clipstation.ps1 -Command 'powershell -File out\x.ps1' -Log out\x.txt [-Timeout 120]
param([Parameter(Mandatory = $true)][string]$Command, [string]$Log = 'out\clipstation.txt', [int]$Timeout = 120)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Station {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SI { public int cb; public string r, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, cb2; public IntPtr r2, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr p, t; public int pid, tid; }
  [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowStation(string n, int f, uint a, IntPtr s);
  [DllImport("user32", SetLastError = true)] static extern bool SetProcessWindowStation(IntPtr h);
  [DllImport("user32")] static extern IntPtr GetProcessWindowStation();
  [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateDesktop(string n, IntPtr d, IntPtr m, int f, uint a, IntPtr s);
  [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder b, int n, out int need);
  [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcess(string a, StringBuilder c, IntPtr pa, IntPtr ta, bool inh, int f, IntPtr env, string dir, ref SI si, out PI pi);
  [DllImport("kernel32")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr h, out int c);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a, string n);
  [DllImport("kernel32")] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32")] static extern bool TerminateJobObject(IntPtr j, uint c);
  [DllImport("user32")] public static extern uint GetClipboardSequenceNumber();
  public static string Run(string cmd, string dir, uint ms) {
    IntPtr was = GetProcessWindowStation(), ws = CreateWindowStation(null, 0, 0x37F, IntPtr.Zero);
    if (ws == IntPtr.Zero) return "no window station: " + Marshal.GetLastWin32Error();
    int need; var name = new StringBuilder(256); GetUserObjectInformation(ws, 2, name, 512, out need);
    if (!SetProcessWindowStation(ws)) return "not set: " + Marshal.GetLastWin32Error();
    IntPtr d = CreateDesktop("Default", IntPtr.Zero, IntPtr.Zero, 0, 0x1FF, IntPtr.Zero); int de = Marshal.GetLastWin32Error();
    SetProcessWindowStation(was);
    if (d == IntPtr.Zero) return "no desktop: " + de;
    var si = new SI(); si.cb = Marshal.SizeOf(typeof(SI)); si.desktop = name + "\\Default"; PI pi;
    if (!CreateProcess(null, new StringBuilder(cmd), IntPtr.Zero, IntPtr.Zero, false, 0x08000000 | 4, IntPtr.Zero, dir, ref si, out pi)) return "not started: " + Marshal.GetLastWin32Error();
    IntPtr job = CreateJobObject(IntPtr.Zero, null); AssignProcessToJobObject(job, pi.p); ResumeThread(pi.t);
    int code = -1; bool late = WaitForSingleObject(pi.p, ms) != 0; if (late) TerminateJobObject(job, 1); else GetExitCodeProcess(pi.p, out code);
    return si.desktop + (late ? " TIMEOUT" : " exit " + code);
  }
  [DllImport("kernel32")] static extern uint ResumeThread(IntPtr t);
}
'@
$n0 = [Station]::GetClipboardSequenceNumber()
if (Test-Path $Log) { Clear-Content $Log }
$r = [Station]::Run("cmd /c $Command > `"$Log`" 2>&1", (Get-Location).Path, $Timeout * 1000)
if (Test-Path $Log) { Get-Content $Log }
"[station] $r; the person's clipboard $(if ([Station]::GetClipboardSequenceNumber() -eq $n0) { 'was not touched' } else { 'changed meanwhile (by them or another program)' })"
