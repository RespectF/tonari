# A real exclusive full-screen Direct3D window. Writes "exclusive" or "lost" to the report file every 200 ms.
param([string]$Report)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Screen3D {
    [StructLayout(LayoutKind.Sequential)] struct Desc { public int Width, Height, Rate, Per, Format, Scan, Scaling, Count, Quality, Usage, Buffers; public IntPtr Window; public int Windowed, Effect, Flags; }
    [DllImport("d3d11.dll")] static extern int D3D11CreateDeviceAndSwapChain(IntPtr adapter, int type, IntPtr software, uint flags, IntPtr levels, uint count, uint sdk, ref Desc desc, out IntPtr chain, out IntPtr device, out int level, out IntPtr context);
    delegate int SetFull(IntPtr self, int isOn, IntPtr output);
    delegate int GetFull(IntPtr self, out int isOn, out IntPtr output);
    delegate int Draw(IntPtr self, uint sync, uint flags);
    static IntPtr chain;
    static T Method<T>(int slot) { return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(chain), slot * IntPtr.Size), typeof(T)); }
    // Hardware first, then the software renderer.
    public static void Open(IntPtr window, int width, int height) {
        int code = -1;
        foreach (int type in new[] { 1, 5 }) {
            Desc desc = new Desc { Width = width, Height = height, Rate = 60, Per = 1, Format = 28, Count = 1, Usage = 0x20, Buffers = 2, Window = window, Windowed = 1, Flags = 2 };
            IntPtr device, context; int level;
            code = D3D11CreateDeviceAndSwapChain(IntPtr.Zero, type, IntPtr.Zero, 0, IntPtr.Zero, 0, 7, ref desc, out chain, out device, out level, out context);
            if (code == 0) break;
        }
        Marshal.ThrowExceptionForHR(code);
    }
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, IntPtr extra);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    // Only the front window may take the whole screen, and Windows lets a program come to the front right after a key press.
    public static bool Take(IntPtr window) {
        keybd_event(0x12, 0, 0, IntPtr.Zero); keybd_event(0x12, 0, 2, IntPtr.Zero);
        SetForegroundWindow(window);
        return Method<SetFull>(10)(chain, 1, IntPtr.Zero) == 0;
    }
    public static bool IsFull() { int isOn; IntPtr output; Method<GetFull>(11)(chain, out isOn, out output); return isOn != 0; }
    public static void Show() { Method<Draw>(8)(chain, 0, 0); }
}
'@
$form = New-Object Windows.Forms.Form
$form.Text = 'Linzhuo full screen'
$form.FormBorderStyle = 'None'
$form.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 200
$script:isTaken = $false
$timer.Add_Tick({
    [Screen3D]::Show()
    if ($script:isTaken) { Add-Content $Report $(if ([Screen3D]::IsFull()) { 'exclusive' } else { 'lost' }) } else { $script:isTaken = [Screen3D]::Take($form.Handle) }
})
$form.Add_Shown({ [Screen3D]::Open($form.Handle, $form.Width, $form.Height); $timer.Start() })
[Windows.Forms.Application]::Run($form)
