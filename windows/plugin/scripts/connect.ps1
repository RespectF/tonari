# 把 Claude Code 的工作状态接到桌宠：connect.ps1 claude
# 只在你主动运行时才改动 Claude Code 的配置，重复运行不会重复添加。
param([string]$Target)

if ($Target -ne 'claude') { Write-Host '用法：connect.ps1 claude'; exit 2 }

$root = Split-Path $PSScriptRoot
$tool = @((Get-Command claude -ErrorAction SilentlyContinue).Source, (Join-Path $HOME '.local\bin\claude.exe')) |
    Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $tool) { Write-Host '没找到 claude 命令，先装 Claude Code'; exit 1 }

& $tool plugin marketplace add $root
& $tool plugin install 'desk-pet@opc-local'
if ($LASTEXITCODE -ne 0) { Write-Host '没装上，原因见上面 Claude Code 的提示'; exit 1 }
Write-Host '接好了，新开的 Claude Code 会话生效。'
