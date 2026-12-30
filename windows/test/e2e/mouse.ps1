# Drives the real mouse for tests. -Steps is JSON: [["glide",x,y,ms],["down"],["up"],["right"],["wait",ms],["key",code],["shot",file]]
param([string]$Steps)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type -Namespace Desk -Name Input -MemberDefinition @'
[DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
[DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
[DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out System.Drawing.Point point);
'@ -ReferencedAssemblies System.Drawing
$width = [Desk.Input]::GetSystemMetrics(0); $height = [Desk.Input]::GetSystemMetrics(1)
function Send-Button([uint32]$flags, $x = 0, $y = 0) { [Desk.Input]::mouse_event($flags, $x, $y, 0, [UIntPtr]::Zero) }
function Set-Pointer($x, $y) { Send-Button 0x8001 ([int][Math]::Ceiling($x * 65536 / $width)) ([int][Math]::Ceiling($y * 65536 / $height)) }
foreach ($step in ($Steps | ConvertFrom-Json)) {
    switch ($step[0]) {
        'glide' {
            $from = New-Object System.Drawing.Point; [void][Desk.Input]::GetCursorPos([ref]$from)
            $count = [Math]::Max(2, [int]($step[3] / 15))
            for ($i = 1; $i -le $count; $i++) { Set-Pointer ($from.X + ($step[1] - $from.X) * $i / $count) ($from.Y + ($step[2] - $from.Y) * $i / $count); Start-Sleep -Milliseconds 15 }
        }
        'down' { Send-Button 0x0002 }
        'up' { Send-Button 0x0004 }
        'right' { Send-Button 0x0008; Send-Button 0x0010 }
        'key' { [Desk.Input]::keybd_event($step[1], 0, 0, [UIntPtr]::Zero); [Desk.Input]::keybd_event($step[1], 0, 2, [UIntPtr]::Zero) }
        'shot' {
            $area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
            $image = New-Object Drawing.Bitmap $area.Width, $area.Height
            [Drawing.Graphics]::FromImage($image).CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
            $image.Save($step[1])
        }
        'wait' { Start-Sleep -Milliseconds $step[1] }
    }
}
