# 插件 hook：把当前会话的状态写成一个小文件，桌宠读它来提醒你。
# Claude Code 和 Codex 共用。只记项目文件夹名和状态，不记对话内容；任何情况都以 0 退出且不输出，绝不影响它们本身。
# 动作：started 会话开始 | prompt 你发话 | waiting 等你 | progress 工具跑完 | done 本轮结束 | ended 会话关闭
param([string]$Action, [string]$Source = 'claude-code')

$WaitingGrace = 5      # 秒：等你确认时，别的工具跑完不算你处理过了
$LockTimeout = 3000    # 毫秒

function Get-Seconds([DateTime]$Time) { ([DateTimeOffset]$Time).ToUnixTimeMilliseconds() / 1000.0 }

function Read-Status([string]$File) {
    try { [IO.File]::ReadAllText($File) | ConvertFrom-Json } catch { $null }
}

function Write-Status([string]$File, $Status) {
    $temp = Join-Path (Split-Path $File) ('.' + [Guid]::NewGuid().ToString('N'))
    try {
        [IO.File]::WriteAllText($temp, ($Status | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))
        if ([IO.File]::Exists($File)) { [IO.File]::Replace($temp, $File, [NullString]::Value) } else { [IO.File]::Move($temp, $File) }
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
}

function Get-Project([string]$Folder) {
    $name = ($Folder -replace '[\\/]+$', '' -split '[\\/]')[-1]
    if ($name) { $name } else { '未命名' }
}

# 工具跑完是后台上报的，可能比后面的事件晚到：旧事件不许盖掉新状态
function Test-Outdated($Old, $Hook, [string]$Agent, [double]$Now) {
    if ($Action -ne 'progress') { return $false }
    if (-not $Old -or $Old.updated_at -gt $Now) { return $true }
    if ($Old.state -ne 'waiting') { return $false }
    $Old.waiting_agent -ne $Agent -or ($Old.waiting_tool -ne $Hook.tool_name -and $Now - $Old.updated_at -lt $WaitingGrace)
}

function Update-Status([string]$File, $Hook, [double]$Now) {
    if ($Action -eq 'ended') { [IO.File]::Delete($File); return }
    $old = Read-Status $File
    $agent = if ($Hook.agent_id) { [string]$Hook.agent_id } else { 'main' }
    if (Test-Outdated $old $Hook $agent $Now) { return }
    $state = if ($Action -in 'prompt', 'progress') { 'working' } else { $Action }
    $started = if ($Action -eq 'prompt') { $Now } elseif ($old) { $old.turn_started_at } else { $null }
    $status = [ordered]@{ session_id = $Hook.session_id; source = $Source; state = $state; project = Get-Project $Hook.cwd; updated_at = $Now; turn_started_at = $started }
    if ($Action -eq 'waiting') { $status.waiting_tool = $Hook.tool_name; $status.waiting_agent = $agent }
    Write-Status $File $status
}

try {
    if ($env:DESKPET_CHILD) { exit 0 }    # 桌宠自己的聊天进程
    if ($Action -notin 'started', 'prompt', 'waiting', 'progress', 'done', 'ended') { exit 0 }
    if ($Source -notin 'claude-code', 'codex') { exit 0 }
    $now = Get-Seconds (Get-Process -Id $PID).StartTime
    $reader = New-Object IO.StreamReader ([Console]::OpenStandardInput()), (New-Object Text.UTF8Encoding $false)
    $data = $reader.ReadToEnd() | ConvertFrom-Json
    if ($data.session_id -notmatch '\A[A-Za-z0-9_-]+\z') { exit 0 }

    $petHome = if ($env:DESKPET_HOME) { $env:DESKPET_HOME } else { Join-Path $env:APPDATA 'DeskPet' }
    $folder = Join-Path $petHome 'sessions'
    [void][IO.Directory]::CreateDirectory($folder)
    $lock = New-Object Threading.Mutex $false, "Local\linzhuo-$($data.session_id)"
    try { $isMine = $lock.WaitOne($LockTimeout) } catch [Threading.AbandonedMutexException] { $isMine = $true }
    if ($isMine) {
        try { Update-Status (Join-Path $folder "$($data.session_id).json") $data $now } finally { $lock.ReleaseMutex() }
    }
} catch { }
exit 0
