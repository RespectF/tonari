# Prints a number every two seconds while a match is on: 3 means a Direct3D program owns the whole screen (exclusive full screen).
# Only asks Windows; it never looks at the game itself. Ends when the pet is gone.
# -Once prints it a single time and ends.
param([int]$Parent, [switch]$Once)
$ErrorActionPreference = 'Stop'
Add-Type -Namespace Linzhuo -Name Shell -MemberDefinition '[DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);'
while (Get-Process -Id $Parent -ErrorAction SilentlyContinue) {
    $state = 0
    [void][Linzhuo.Shell]::SHQueryUserNotificationState([ref]$state)
    [Console]::Out.WriteLine($state)
    [Console]::Out.Flush()
    if ($Once) { break }
    Start-Sleep -Seconds 2
}
