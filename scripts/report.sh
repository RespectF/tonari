#!/bin/bash
# 插件 hook：把当前会话的状态写成一个小文件。Claude Code 和 Codex 共用。
# 任何情况都以 0 退出且不输出，绝不影响它们本身。
# 动作：started 会话开始 | prompt 用户发话 | waiting 等用户 | progress 工具跑完 | done 本轮结束 | ended 会话关闭
action="$1"
source_name="${2:-claude-code}"
[ "$(uname)" = Darwin ] || exit 0
[ -z "$DESKPET_CHILD" ] || exit 0          # 桌宠自己的聊天进程
command -v jq >/dev/null 2>&1 || exit 0
. "${BASH_SOURCE[0]%/*}/common.sh"

input=$(cat)
id=$(jq -r '.session_id // empty' <<<"$input" 2>/dev/null)
case "$id" in ''|*[!A-Za-z0-9_-]*) exit 0 ;; esac

file="$PET_HOME/sessions/$id.json"
if [ "$action" = ended ]; then
  rm -f "$file"
  exit 0
fi

umask 077
mkdir -p "$PET_HOME/sessions" 2>/dev/null || exit 0
temp="$PET_HOME/sessions/.$id.$$"
old=$(cat "$file" 2>/dev/null)
# progress 遇到 waiting 时：只有同一个代理的同名工具跑完，或已等了 5 秒以上，才算用户处理过了；
# 并行的其他工具、别的子代理跑完，不冲掉“等你确认”。
if jq -c --arg action "$action" --arg source "$source_name" --arg host "${__CFBundleIdentifier:-}" --arg old "$old" '
    ($old | try fromjson catch null) as $old
    | . as $in
    | (.agent_id // "main") as $agent
    | if $action == "progress" and $old.state == "waiting"
         and ($old.waiting_agent != $agent or ($old.waiting_tool != .tool_name and now - $old.updated_at < 5))
      then $old
      else {
        session_id,
        source: $source,
        state: ({prompt: "working", progress: "working"}[$action] // $action),
        project: ((.cwd // "") | sub("/+$"; "") | split("/") | last // "" | if . == "" then "未命名" else . end),
        updated_at: now,
        turn_started_at: (if $action == "prompt" then now else $old.turn_started_at end),
        host_app: (if ($host | test("^[A-Za-z0-9.-]+$")) then $host else null end)
      } + (if $action == "waiting" then {waiting_tool: $in.tool_name, waiting_agent: $agent} else {} end)
      end' <<<"$input" >"$temp" 2>/dev/null; then
  mv -f "$temp" "$file" 2>/dev/null
fi
rm -f "$temp"
exit 0
