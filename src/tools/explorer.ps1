# Helper for explorer.js: lists and controls open windows. Also finds the File Explorer window (and tab) the user sees,
# reports its folder and moves it to another one. Reads one JSON request per
# line, answers with one base64 JSON line, and exits when Cleo closes its input.
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Diagnostics; using System.Collections.Generic; using System.Runtime.InteropServices;
[ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IProvider { void QueryService(ref Guid service, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[ComImport, Guid("00000114-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IOleWin { void GetWindow(out IntPtr h); }
public class Info { public long hwnd; public int pid; public string app, exe, title; public bool minimized, overlay; public int tabs; }
public static class Win {
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", SetLastError = true)] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  static readonly Dictionary<int, string[]> names = new Dictionary<int, string[]>();
  static string[] Name(int pid) {
    string[] n;
    if (names.TryGetValue(pid, out n)) return n;
    string exe = "", app = "";
    try { using (Process p = Process.GetProcessById(pid)) { exe = p.ProcessName; try { app = p.MainModule.FileVersionInfo.FileDescription; } catch { } } } catch { }
    n = new string[] { String.IsNullOrWhiteSpace(app) ? exe : app.Trim(), exe };
    if (names.Count > 300) names.Clear();
    return names[pid] = n;
  }
  public static Info[] List(int skip) {
    List<Info> all = new List<Info>();
    IntPtr front = GetForegroundWindow();
    for (IntPtr h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = GetWindow(h, 2)) {
      if (!IsWindowVisible(h) || Cloaked(h)) continue;
      int pid; GetWindowThreadProcessId(h, out pid);
      int style = GetWindowLong(h, -20);
      if (pid == skip || (style & 0x80) != 0 || (style & 0x08000000) != 0) continue; // tool windows, never focusable
      StringBuilder t = new StringBuilder(400), c = new StringBuilder(100);
      GetWindowText(h, t, 400); GetClassName(h, c, 100);
      string cls = c.ToString();
      if (t.Length == 0 || cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd") continue;
      string[] n = Name(pid);
      int tabs = 0;
      for (IntPtr k = FindWindowEx(h, IntPtr.Zero, "ShellTabWindowClass", null); k != IntPtr.Zero; k = FindWindowEx(h, k, "ShellTabWindowClass", null)) tabs++;
      all.Add(new Info { hwnd = h.ToInt64(), pid = pid, app = n[0], exe = n[1], title = t.ToString(), minimized = IsIconic(h), overlay = (style & 8) != 0 && h != front, tabs = tabs });
    }
    return all.ToArray();
  }
  // The pid check makes sure a recycled window number never hits another app.
  public static bool Open(long hwnd, int pid) { IntPtr h = new IntPtr(hwnd); int p; if (!IsWindow(h) || !IsWindowVisible(h)) return false; GetWindowThreadProcessId(h, out p); return p == pid; }
  public static bool Act(long hwnd, string what) {
    IntPtr h = new IntPtr(hwnd);
    if (what == "switch_to") { Raise(h); return true; }
    int cmd = what == "minimize" ? 0xF020 : what == "maximize" ? 0xF030 : what == "close" ? 0xF060 : 0xF120; // close is the same message as clicking the X
    return PostMessage(h, 0x112, new IntPtr(cmd), IntPtr.Zero);
  }
  [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int ht, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
  public static bool Cloaked(IntPtr h) { int v; return DwmGetWindowAttribute(h, 14, out v, 4) == 0 && v != 0; } // on another virtual desktop
  public static IntPtr Tab(object browser) {
    Guid s = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837"), i = new Guid("000214E2-0000-0000-C000-000000000046");
    object o; ((IProvider)browser).QueryService(ref s, ref i, out o);
    IntPtr h; ((IOleWin)o).GetWindow(out h); return h;
  }
  static bool Topmost(IntPtr h) { return (GetWindowLong(h, -20) & 8) != 0; }
  public static void Raise(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    if (SetForegroundWindow(h) && GetForegroundWindow() == h) return;
    if (Topmost(h)) return;
    // Windows often refuses focus changes. A moment as topmost lifts it anyway,
    // but it must not stay that way or it would cover Cleo.
    SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x13);
    for (int i = 0; i < 10; i++) {
      SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x13);
      if (!Topmost(h)) break;
      System.Threading.Thread.Sleep(20);
    }
  }
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int l, t, r, b; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
  // { still topmost, covered by a window of another program }
  public static bool[] Above(long hwnd) {
    IntPtr me = new IntPtr(hwnd); Rect m, r; int mine, pid;
    GetWindowRect(me, out m); GetWindowThreadProcessId(me, out mine);
    bool covered = false; int n = 0;
    for (IntPtr h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero && h != me && n < 2000; h = GetWindow(h, 2), n++) {
      if (!IsWindowVisible(h) || IsIconic(h) || !GetWindowRect(h, out r)) continue;
      if (r.l >= m.r || r.r <= m.l || r.t >= m.b || r.b <= m.t || Cloaked(h)) continue;
      GetWindowThreadProcessId(h, out pid);
      StringBuilder t = new StringBuilder(20); GetWindowText(h, t, 20);
      if (pid != mine && t.ToString() != "Cleo") { covered = true; break; } // two Cleos would fight forever
    }
    return new bool[] { Topmost(me), covered };
  }
}
'@
$shell = New-Object -ComObject Shell.Application
function Find-Window {
  $byHwnd = @{}
  foreach ($w in $shell.Windows()) {
    try {
      if ($w.FullName -notlike '*\explorer.exe') { continue }
      $h = [int64]$w.HWND
      if (-not $byHwnd.ContainsKey($h)) { $byHwnd[$h] = New-Object System.Collections.ArrayList }
      [void]$byHwnd[$h].Add($w)
    } catch { }
  }
  $minimized = $null
  $h = if ($byHwnd.Count) { [Win]::GetTopWindow([IntPtr]::Zero) } else { [IntPtr]::Zero }
  while ($h -ne [IntPtr]::Zero) { # front to back, so the first match is the one the user sees
    if ($byHwnd.ContainsKey($h.ToInt64()) -and -not [Win]::Cloaked($h)) {
      $tabs = $byHwnd[$h.ToInt64()]; $pick = $tabs[0]
      if ($tabs.Count -gt 1) {
        $active = [Win]::FindWindowEx($h, [IntPtr]::Zero, 'ShellTabWindowClass', $null)
        foreach ($t in $tabs) { try { if ([Win]::Tab($t) -eq $active) { $pick = $t } } catch { } }
      }
      if (-not [Win]::IsIconic($h)) { return $pick }
      if (-not $minimized) { $minimized = $pick }
    }
    $h = [Win]::GetWindow($h, 2)
  }
  return $minimized
}
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $out = @{ found = $false; path = $null }
  try {
    $r = $line | ConvertFrom-Json
    if ($r.list) { $out.windows = @([Win]::List([int]$r.skip)) }
    elseif ($r.above) { $a = [Win]::Above([int64]$r.above); $out.topmost = $a[0]; $out.covered = $a[1] }
    elseif ($r.act) {
      $out.open = [Win]::Open([int64]$r.hwnd, [int]$r.pid)
      $out.ok = $out.open -and ($r.act -eq 'check' -or [Win]::Act([int64]$r.hwnd, [string]$r.act))
    }
    elseif ($w = Find-Window) {
      $out.found = $true
      if ($r.go) { $w.Navigate2([string]$r.go); [Win]::Raise([IntPtr][int64]$w.HWND); $out.path = $r.go }
      else { try { $out.path = [string]$w.Document.Folder.Self.Path } catch { } }
    }
  } catch { $out.error = $_.Exception.Message; $out.found = $false }
  [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $out -Compress))))
  [Console]::Out.Flush()
}
