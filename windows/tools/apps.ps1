# Lists the apps in the Start menu as JSON, or opens one of them by the id from that list.
param([string]$Open)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
if ($Open) {
    Start-Process -FilePath "shell:AppsFolder\$Open"
    '{"opened":true}'
    exit 0
}
$folder = (New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder')
$apps = @($folder.Items() | ForEach-Object { [pscustomobject]@{ name = [string]$_.Name; id = [string]$_.Path } })
ConvertTo-Json -InputObject $apps -Compress
