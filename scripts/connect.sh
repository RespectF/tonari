#!/bin/bash
# 把编程助手的工作状态接到桌宠：connect.sh claude | codex | deepseek
# 只在你主动运行时才改动对方的配置，重复运行不会重复添加。
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
market=opc-local

find_tool() {
  local path
  if path="$(command -v "$1" 2>/dev/null)"; then echo "$path"; return; fi
  shift
  for path in "$@"; do [ -x "$path" ] && { echo "$path"; return; }; done
  return 1
}

case "${1:-}" in
  claude)
    tool="$(find_tool claude "$HOME/.local/bin/claude")" || { echo "没找到 claude 命令，先装 Claude Code" >&2; exit 1; }
    "$tool" plugin marketplace add "$root" || true
    "$tool" plugin install "desk-pet@$market"
    echo "接好了，新开的 Claude Code 会话生效。" ;;
  codex)
    tool="$(find_tool codex /Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex)" || { echo "没找到 codex 命令，先装 ChatGPT 桌面版或 Codex" >&2; exit 1; }
    "$tool" plugin marketplace add "$root" || true
    "$tool" plugin add "desk-pet@$market"
    echo "装好了。还差一步：在 Codex 里输入 /hooks（桌面版在「设置 → Hooks」），信任 desk-pet 的 hooks，否则不会生效。" ;;
  deepseek)
    home="${DSH_HOME:-$HOME/.dsh}"
    [ -d "$home" ] || { echo "没找到 $home，先打开一次 DeepSeek Harness" >&2; exit 1; }
    patch="$home/cordis.patch.yml"
    plugin="$root/integrations/deepseek-harness/desk-pet-status.mjs"
    if grep -q 'id: desk-pet-status' "$patch" 2>/dev/null; then echo "已经接过了：$patch"; exit 0; fi
    # 文件里可能有你自己的设置：只在末尾追加，先留一份备份
    if [ -s "$patch" ]; then
      grep -qE '^- ' "$patch" || { echo "$patch 的写法和预期不同，没有改动。请手动加上 $plugin" >&2; exit 1; }
      cp -p "$patch" "$patch.before-desk-pet"
      [ -z "$(tail -c1 "$patch")" ] || echo >>"$patch"
    fi
    quoted="'${plugin//\'/\'\'}'"
    printf '%s\n' "# 桌宠「邻桌」：显示 Harness 的工作状态，不想要就删掉这三行" "- insert:" "    - {id: desk-pet-status, name: $quoted}" >>"$patch"
    echo "接好了，重开 DeepSeek Harness 生效。加在了 $patch 末尾。" ;;
  *) echo "用法：connect.sh claude | codex | deepseek" >&2; exit 2 ;;
esac
