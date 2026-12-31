#!/bin/bash
# 把编程助手的工作状态接到桌宠：connect.sh claude | codex | deepseek
# 只在你主动运行时才改动对方的配置，重复运行不会重复添加。
# 要给人看的话都中英各一行；「邻桌」里点「接上」时，程序会按界面语言挑一行显示。
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
market=opc-local

say() { printf '%s\n%s\n' "$1" "$2"; }
fail() { say "$1" "$2" >&2; exit 1; }

find_tool() {
  local path
  if path="$(command -v "$1" 2>/dev/null)"; then echo "$path"; return; fi
  shift
  for path in "$@"; do [ -x "$path" ] && { echo "$path"; return; }; done
  return 1
}

connect_claude() {
  local tool
  tool="$(find_tool claude "$HOME/.local/bin/claude")" || fail "没找到 claude 命令，先装 Claude Code" "Can't find the claude command. Install Claude Code first."
  "$tool" plugin marketplace add "$root" || true
  "$tool" plugin install "desk-pet@$market"
  say "接好了，新开的 Claude Code 会话生效。" "Connected. It takes effect in new Claude Code sessions."
}

connect_codex() {
  local tool
  tool="$(find_tool codex /Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex)" || fail "没找到 codex 命令，先装 ChatGPT 桌面版或 Codex" "Can't find the codex command. Install the ChatGPT desktop app or Codex first."
  "$tool" plugin marketplace add "$root" || true
  "$tool" plugin add "desk-pet@$market"
  say "装好了。还差一步：在 Codex 里输入 /hooks（桌面版在「设置 → Hooks」），信任 desk-pet 的 hooks，否则不会生效。" \
    "Installed. One more step: type /hooks in Codex (desktop app: Settings → Hooks) and trust the desk-pet hooks, or it won't work."
}

# 对方的配置动之前先留一份；最早那份不覆盖
backup() {
  local copy="$1.before-desk-pet"
  [ ! -e "$copy" ] || copy="$copy-$(date +%Y%m%d%H%M%S)"
  cp -p "$1" "$copy"
}

# 换过安装位置：只把那一行里的路径换成现在的，别的都不动
repoint() {
  local patch="$1" entry="$2" temp
  temp="$(mktemp)"
  ENTRY="$entry" awk '
    /^[^#]*id: desk-pet-status/ && match($0, /name: \047([^\047]|\047\047)*\047/) {
      $0 = substr($0, 1, RSTART - 1) ENVIRON["ENTRY"] substr($0, RSTART + RLENGTH)
    }
    { print }' "$patch" >"$temp"
  if grep -E '^[^#]*id: desk-pet-status' "$temp" | grep -qF -- "$entry"; then
    backup "$patch"
    cat "$temp" >"$patch"
    rm -f "$temp"
  else
    rm -f "$temp"
    fail "$patch 里 desk-pet-status 的写法和预期不同，没有改动。请手动把它的路径改成 $plugin" "$patch has an unexpected desk-pet-status entry, so nothing was changed. Please point it to $plugin yourself."
  fi
}

connect_deepseek() {
  local home="${DSH_HOME:-$HOME/.dsh}" patch entry quote="'"
  [ -d "$home" ] || fail "没找到 ${home}，先打开一次 DeepSeek Harness" "Can't find $home. Open DeepSeek Harness once first."
  patch="$home/cordis.patch.yml"
  plugin="$root/integrations/deepseek-harness/desk-pet-status.mjs"
  # 单引号在 YAML 里写两遍；借变量来写，系统自带的旧 bash 直接写会多出反斜杠
  entry="name: '${plugin//$quote/$quote$quote}'"
  if grep -qE '^[^#]*id: desk-pet-status' "$patch" 2>/dev/null; then
    if grep -E '^[^#]*id: desk-pet-status' "$patch" | grep -qF -- "$entry"; then say "已经接过了：$patch" "Already connected: $patch"; return; fi
    repoint "$patch" "$entry"
    say "接好了，插件的位置换成了现在这份。几秒后生效；没反应就重开 DeepSeek Harness。" "Connected. The plugin path now points to this copy. It takes effect in a few seconds; if nothing happens, reopen DeepSeek Harness."
    return
  fi
  # 文件里可能有你自己的设置：只在末尾追加，先留一份备份
  if [ -s "$patch" ]; then
    grep -qE '^- ' "$patch" || fail "$patch 的写法和预期不同，没有改动。请手动加上 $plugin" "$patch isn't in the expected format, so nothing was changed. Please add $plugin yourself."
    backup "$patch"
    [ -z "$(tail -c1 "$patch")" ] || echo >>"$patch"
  fi
  printf '%s\n' "# 桌宠「邻桌」：显示 Harness 的工作状态，不想要就删掉这三行" "- insert:" "    - {id: desk-pet-status, $entry}" >>"$patch"
  say "接好了，几秒后生效；没反应就重开 DeepSeek Harness。加在了 $patch 末尾。" "Connected. It takes effect in a few seconds; if nothing happens, reopen DeepSeek Harness. Added at the end of $patch."
}

case "${1:-}" in
  claude) connect_claude ;;
  codex) connect_codex ;;
  deepseek) connect_deepseek ;;
  *) say "用法：connect.sh claude | codex | deepseek" "Usage: connect.sh claude | codex | deepseek" >&2; exit 2 ;;
esac
