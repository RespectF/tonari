# A plain coloured window for tests. Pressing the mouse on it starts dragging the given file, like dragging from Explorer.
# -Full covers the whole screen and stays on top, like a full-screen game.
param([string]$File, [switch]$Full)
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
$form = New-Object Windows.Forms.Form
$form.Text = 'Linzhuo test window'
$form.StartPosition = 'Manual'
$form.Location = New-Object Drawing.Point 60, 60
$form.Size = New-Object Drawing.Size 420, 320
$form.BackColor = [Drawing.Color]::FromArgb(255, 0, 128)
if ($Full) {
    $form.FormBorderStyle = 'None'
    $form.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds
    $form.TopMost = $true
}
$form.Add_Shown({ $form.Activate() })
$form.Add_MouseDown({
    $files = New-Object Collections.Specialized.StringCollection
    [void]$files.Add($File)
    $data = New-Object Windows.Forms.DataObject
    $data.SetFileDropList($files)
    [void]$form.DoDragDrop($data, 'Copy')
})
[Windows.Forms.Application]::Run($form)
