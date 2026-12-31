# Prints the window right below the pet: its app name and its place on the screen in real pixels, or null.
param([uint32]$Skip)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class FrontWindow {
    public uint Pid; public string Title; public int X, Y, Width, Height;

    delegate bool Visit(IntPtr window, IntPtr extra);
    [StructLayout(LayoutKind.Sequential)] struct Box { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr extra);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Box value, int size);

    const int ToolWindow = 0x80, TopMost = 0x8, ClickThrough = 0x20, NoActivate = 0x08000000;
    static readonly HashSet<string> Desktop = new HashSet<string> { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd" };

    static string Read(Func<IntPtr, StringBuilder, int, int> source, IntPtr window) {
        StringBuilder text = new StringBuilder(512);
        source(window, text, text.Capacity);
        return text.ToString();
    }

    static FrontWindow Look(IntPtr window, uint skip) {
        if (!IsWindowVisible(window) || IsIconic(window)) return null;
        if ((GetWindowLong(window, -20) & (ToolWindow | ClickThrough | NoActivate)) != 0) return null;
        uint pid; GetWindowThreadProcessId(window, out pid);
        if (pid == skip) return null;
        // Windows on another virtual desktop and suspended store apps are "cloaked".
        int cloaked; if (DwmGetWindowAttribute(window, 14, out cloaked, 4) == 0 && cloaked != 0) return null;
        if (Desktop.Contains(Read(GetClassName, window))) return null;
        string title = Read(GetWindowText, window);
        Box box; if (title.Length == 0 || DwmGetWindowAttribute(window, 9, out box, Marshal.SizeOf(typeof(Box))) != 0) return null;
        if (box.Right - box.Left < 100 || box.Bottom - box.Top < 100) return null;
        return new FrontWindow { Pid = pid, Title = title, X = box.Left, Y = box.Top, Width = box.Right - box.Left, Height = box.Bottom - box.Top };
    }

    // Small always-on-top widgets sit above everything, so a normal window wins over them.
    public static FrontWindow Find(uint skip) {
        FrontWindow normal = null, pinned = null;
        EnumWindows((window, extra) => {
            FrontWindow found = Look(window, skip);
            if (found == null) return true;
            if ((GetWindowLong(window, -20) & TopMost) != 0) { pinned = pinned ?? found; return true; }
            normal = found;
            return false;
        }, IntPtr.Zero);
        return normal ?? pinned;
    }
}
'@
$window = [FrontWindow]::Find($Skip)
if (-not $window) { 'null'; exit 0 }
$process = Get-Process -Id $window.Pid -ErrorAction SilentlyContinue
$name = ''
# Store apps all run inside the same host, so their own title says more.
if ($process -and $process.ProcessName -ne 'ApplicationFrameHost') {
    try { $name = [Diagnostics.FileVersionInfo]::GetVersionInfo($process.Path).FileDescription } catch { }
    if (-not $name) { $name = $process.ProcessName }
}
if (-not $name) { $name = $window.Title }
ConvertTo-Json -InputObject @{ app = "$name".Trim(); x = $window.X; y = $window.Y; width = $window.Width; height = $window.Height } -Compress
