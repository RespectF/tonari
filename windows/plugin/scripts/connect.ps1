# 把编程助手的工作状态接到桌宠：connect.ps1 claude | codex | deepseek
# 只在你主动运行时才改动对方的配置，重复运行不会重复添加。
# 退出码：0 接好了，2 用法不对，3 没找到对方，4 对方没让装，5 对方的设置文件看不懂、没有动。
param([string]$Target, [string]$Tool)

function Say([string]$Chinese, [string]$English) { Write-Host $Chinese; Write-Host $English }

$root = Split-Path $PSScriptRoot

function Connect-Claude {
    $found = @($Tool, (Get-Command claude -ErrorAction SilentlyContinue).Source, (Join-Path $HOME '.local\bin\claude.exe')) |
        Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
    if (-not $found) { Say '没找到 claude 命令，先装 Claude Code' 'Claude Code was not found. Install it first.'; return 3 }
    & $found plugin marketplace add $root | Out-Host
    & $found plugin install 'desk-pet@opc-local' | Out-Host
    if ($LASTEXITCODE -ne 0) { Say '没装上，原因见上面 Claude Code 的提示' 'Not installed. See the message from Claude Code above.'; return 4 }
    Say '接好了，新开的 Claude Code 会话生效。' 'Connected. It works in new Claude Code sessions.'
    return 0
}

# 命令行版装在固定位置；ChatGPT 桌面版带的那份按版本分文件夹，用最新的
function Find-Codex {
    $builds = Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\bin'
    $newest = Get-ChildItem -LiteralPath $builds -Directory -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | ForEach-Object { Join-Path $_.FullName 'codex.exe' }
    @($Tool, (Get-Command codex -ErrorAction SilentlyContinue | Where-Object { $_.Source -notlike '*\WindowsApps\*' }).Source, (Join-Path $env:LOCALAPPDATA 'Programs\OpenAI\Codex\bin\codex.exe')) + $newest |
        Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
}

function Connect-Codex {
    $found = Find-Codex
    if (-not $found) { Say '没找到 codex 命令，先装 ChatGPT 桌面版或 Codex' 'Codex was not found. Install the ChatGPT desktop app or Codex first.'; return 3 }
    & $found plugin marketplace add $root | Out-Host
    if ($LASTEXITCODE -ne 0) {
        # 邻桌换了安装位置，旧的那条要先去掉
        & $found plugin marketplace remove opc-local | Out-Host
        & $found plugin marketplace add $root | Out-Host
    }
    & $found plugin add 'desk-pet@opc-local' | Out-Host
    if ($LASTEXITCODE -ne 0) { Say '没装上，原因见上面 Codex 的提示' 'Not installed. See the message from Codex above.'; return 4 }
    Say '接好了。还差一步：在 Codex 里输入 /hooks（桌面版在「设置 → Hooks」），信任 desk-pet，否则不会生效。' 'Connected. One more step: type /hooks in Codex (desktop app: Settings > Hooks) and trust desk-pet, or it will not work.'
    return 0
}

function Stop-Unreadable([string]$Patch, [string]$Plugin) {
    Say "$Patch 的写法和预期不同，没有改动。请手动加上 $Plugin" "$Patch is not in the expected format, so nothing was changed. Add $Plugin by hand."
    return 5
}

function Connect-Harness {
    # 写不进去就停下，别说成接好了
    $ErrorActionPreference = 'Stop'
    $folder = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $HOME '.dsh' }
    if (-not (Test-Path -LiteralPath $folder)) { Say "没找到 $folder，先打开一次 DeepSeek Harness" "$folder was not found. Open DeepSeek Harness once first."; return 3 }
    # 装好的程序里和源码里，插件放的位置不一样
    $plugin = @((Join-Path $root 'integrations'), (Join-Path (Split-Path (Split-Path $root)) 'integrations')) |
        ForEach-Object { Join-Path $_ 'deepseek-harness\desk-pet-status.mjs' } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $plugin) { Say '安装包里少了 Harness 插件，重装一次邻桌' 'The Harness plugin is missing. Reinstall Linzhuo.'; return 4 }
    $patch = Join-Path $folder 'cordis.patch.yml'
    $name = "name: '$($plugin.Replace("'", "''"))'"
    $entry = "    - {id: desk-pet-status, $name}"
    $utf8 = New-Object Text.UTF8Encoding $false, $true
    # 不是 UTF-8 的文件写回去会变成乱码，读到就停下
    try { $text = if (Test-Path -LiteralPath $patch) { [IO.File]::ReadAllText($patch, $utf8) } else { '' } } catch { return Stop-Unreadable $patch $plugin }
    $lines = @(@($text -split "`r?`n") | Where-Object { $_ -cnotmatch '^\s*(#|$)' })
    $ours = @($lines | Where-Object { $_ -cmatch '^[^#]*id: desk-pet-status' })
    if ($ours -and ($lines | Where-Object { $_.Contains($name) })) { Say "已经接过了：$patch" "Already connected: $patch"; return 0 }

    if ($ours.Count -eq 1 -and $ours[0] -cmatch '^\s*- \{id: desk-pet-status, name: [^{}]*\}\s*$') {
        # 邻桌换了安装位置
        $next = $text.Replace($ours[0], $entry)
    } elseif ($ours -or ($lines -and -not ($lines | Where-Object { $_ -cmatch '^- ' }))) {
        return Stop-Unreadable $patch $plugin
    } else {
        $kept = $text.TrimEnd()
        $next = (@(if ($kept) { $kept }) + '# 桌宠「邻桌」：显示 Harness 的工作状态，不想要就删掉这三行' + '- insert:' + $entry + '') -join "`n"
    }
    # 文件里可能有你自己的设置，先留一份备份；最早那份不覆盖
    $copy = "$patch.before-desk-pet"
    if (Test-Path -LiteralPath $copy) { $copy += Get-Date -Format '-yyyyMMddHHmmss' }
    try {
        if ($text.Trim()) { Copy-Item -LiteralPath $patch -Destination $copy -Force }
        [IO.File]::WriteAllText($patch, $next, $utf8)
    } catch { Write-Host $_.Exception.Message; return 4 }
    Say '接好了，几秒后生效；没反应就重开 DeepSeek Harness。' 'Connected. It takes a few seconds; if nothing happens, reopen DeepSeek Harness.'
    return 0
}

$code = switch ($Target) {
    'claude' { Connect-Claude }
    'codex' { Connect-Codex }
    'deepseek' { Connect-Harness }
    default { Say '用法：connect.ps1 claude | codex | deepseek' 'Usage: connect.ps1 claude | codex | deepseek'; 2 }
}
exit $code
