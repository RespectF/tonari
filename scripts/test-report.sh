#!/bin/bash
# report.sh 的回归测试，用临时目录，不碰真实数据
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export DESKPET_HOME="$(mktemp -d)"
unset DESKPET_CHILD
trap 'rm -rf "$DESKPET_HOME"' EXIT
failures=0
check() { if [ "$2" = "$3" ]; then echo "通过  $1"; else echo "失败  $1：期望「$3」，实际「$2」"; failures=$((failures + 1)); fi; }
report() { "$here/report.sh" "$1" <<<"$2"; }
field() { jq -r ".$1" "$DESKPET_HOME/sessions/s-1.json" 2>/dev/null; }

event='{"session_id":"s-1","cwd":"/Users/me/我的 项目/","prompt":"绝密内容"}'
export __CFBundleIdentifier=com.apple.Terminal
output="$(report prompt "$event" 2>&1)"
check "不输出任何内容" "$output" ""
check "写入状态" "$(field state)" working
check "只取文件夹名，含空格和中文" "$(field project)" "我的 项目"
check "记录所在 App" "$(field host_app)" com.apple.Terminal
check "不落盘提示词" "$(grep -c 绝密 "$DESKPET_HOME/sessions/s-1.json")" 0
check "文件仅本人可读" "$(stat -f %Lp "$DESKPET_HOME/sessions/s-1.json")" 600

check "默认来源是 Claude Code" "$(field source)" claude-code
"$here/report.sh" prompt codex <<<"$event"
check "Codex 单独标来源" "$(field source)" codex

started_at="$(field turn_started_at)"
report progress "$event"
check "本轮开始时间会保留" "$(field turn_started_at)" "$started_at"

tool() { printf '{"session_id":"s-1","cwd":"/x/OPC","tool_name":"%s"%s}' "$1" "${2:+,\"agent_id\":\"$2\"}"; }
report waiting "$(tool Bash)"
report progress "$(tool Read)"
check "并行工具跑完不冲掉等待" "$(field state)" waiting
report progress "$(tool Bash agent-9)"
check "子代理的工具不冲掉等待" "$(field state)" waiting
report progress "$(tool Bash)"
check "等的那个工具跑完就恢复" "$(field state)" working
echo '{坏文件' >"$DESKPET_HOME/sessions/s-1.json"
report progress "$event"
check "旧状态文件损坏也能恢复" "$(field state)" working

report done "$event"
check "状态会更新" "$(field state)" done
__CFBundleIdentifier='x; rm -rf' report done "$event"
check "非法 App 标识被丢弃" "$(field host_app)" null
report ended "$event"
check "会话结束后删除" "$(ls "$DESKPET_HOME/sessions" | wc -l | tr -d ' ')" 0

report prompt '{"session_id":"../../evil","cwd":"/x"}'; check "拒绝路径穿越" "$?" 0
report prompt 'not json'; check "坏输入也正常退出" "$?" 0
DESKPET_CHILD=1 report progress "$event"
check "以上都没有留下文件" "$(find "$DESKPET_HOME" -type f | wc -l | tr -d ' ')" 0

start=$(perl -MTime::HiRes=time -e 'print time')
for _ in 1 2 3 4 5 6 7 8 9 10; do report progress "$event"; done
echo "平均每次 $(perl -MTime::HiRes=time -e "printf '%.0f', (time-$start)*100") 毫秒"
exit "$((failures > 0))"
