# Prints the title of the window that currently receives the keyboard.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -Namespace Desk -Name Front -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr window, System.Text.StringBuilder text, int size);
'@
$text = New-Object System.Text.StringBuilder 512
[void][Desk.Front]::GetWindowText([Desk.Front]::GetForegroundWindow(), $text, $text.Capacity)
$text.ToString()
