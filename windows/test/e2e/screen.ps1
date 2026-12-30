# Saves what is on the screen as a PNG.
param([string]$File)
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
$area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$image = New-Object Drawing.Bitmap $area.Width, $area.Height
$graphics = [Drawing.Graphics]::FromImage($image)
$graphics.CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
$image.Save($File)
