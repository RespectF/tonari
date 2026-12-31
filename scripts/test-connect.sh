#!/bin/bash
# 检查 connect.sh deepseek：只动临时目录，不碰真的 ~/.dsh，也不运行任何编程助手。
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export DSH_HOME="$work/dsh"
patch="$DSH_HOME/cordis.patch.yml"
root="$(cd "$here/.." && pwd)"
plugin="$root/integrations/deepseek-harness/desk-pet-status.mjs"

check() { if eval "$2"; then echo "✓ $1"; else echo "✗ $1" >&2; [ ! -e "$patch" ] || cat "$patch" >&2; exit 1; fi; }
connect() { "$here/connect.sh" "$@" 2>&1; }

check "没装时说清楚，两种语言各一行" '! output="$(connect deepseek)" && [ "$(wc -l <<<"$output")" -eq 2 ] && [[ "$output" == *没找到*"Can'"'"'t find"* ]]'
mkdir -p "$DSH_HOME"
output="$(connect deepseek)"
check "空文件里加三行" '[ "$(wc -l <"$patch")" -eq 3 ] && grep -qF "{id: desk-pet-status, name: '"'"'$plugin'"'"'}" "$patch"'
check "说法是几秒后生效" '[[ "$output" == *几秒后生效*"few seconds"* ]]'
before="$(cat "$patch")"
output="$(connect deepseek)"
check "再接一次不重复" '[ "$(cat "$patch")" = "$before" ] && [[ "$output" == *已经接过了* ]]'

printf '%s' "- insert:
    - {id: my-own, name: 'x'}" >"$patch"
connect deepseek >/dev/null
check "你自己的设置留着，末尾没换行也接得上" 'grep -qF "{id: my-own, name: '"'"'x'"'"'}" "$patch" && [ "$(wc -l <"$patch")" -eq 5 ]'
check "动之前留了一份" 'grep -q my-own "$patch.before-desk-pet" && ! grep -q desk-pet-status "$patch.before-desk-pet"'

# 换了安装位置，旧路径里还带一个引号
sed -i '' "s#name: '$plugin'#name: '/Volumes/It''s old/desk-pet-status.mjs', extra: 1#" "$patch"
output="$(connect deepseek)"
check "只换那一行的路径" 'grep -qF "    - {id: desk-pet-status, name: '"'"'$plugin'"'"', extra: 1}" "$patch" && ! grep -q "s old" "$patch" && [ "$(wc -l <"$patch")" -eq 5 ] && grep -q my-own "$patch"'
check "又留了一份，最早那份没被盖掉" '[ "$(ls "$DSH_HOME" | grep -c before-desk-pet)" -eq 2 ] && ! grep -q desk-pet-status "$patch.before-desk-pet"'

printf '%s\n' "- insert:" "    - id: desk-pet-status" "      name: '/old/desk-pet-status.mjs'" >"$patch"
before="$(cat "$patch")"
check "认不出的写法不乱改" '! connect deepseek >/dev/null && [ "$(cat "$patch")" = "$before" ]'

printf '%s\n' "# - {id: desk-pet-status, name: '/old.mjs'}" "- insert: []" >"$patch"
connect deepseek >/dev/null
check "注释掉的不算接过" 'grep -qE "^    - \{id: desk-pet-status" "$patch"'

printf '%s\n' "just: a map" >"$patch"
check "格式不对就不动" '! connect deepseek >/dev/null && [ "$(cat "$patch")" = "just: a map" ]'

# 装在带引号、带空格的目录里：写进去的引号要成对，再接一次也认得出
odd="$work/it's here"
mkdir -p "$odd/scripts" "$odd/integrations/deepseek-harness"
cp "$here/connect.sh" "$odd/scripts/"
rm -f "$patch"
/bin/bash "$odd/scripts/connect.sh" deepseek >/dev/null
check "路径里有引号也写得对" 'grep -qF "it'"''"'s here/integrations" "$patch" && ! grep -qF "\\" "$patch"'
check "路径里有引号，再接一次不重复" '[[ "$(/bin/bash "$odd/scripts/connect.sh" deepseek)" == *已经接过了* ]]'

# 终端里多半是 UTF-8 环境，系统自带的旧 bash 会把紧跟着变量的全角标点当成变量名
export LANG=en_US.UTF-8 DSH_HOME="$work/none"
check "UTF-8 环境里也说得清楚" '[[ "$(/bin/bash "$here/connect.sh" deepseek 2>&1)" == "没找到 ${DSH_HOME}，"* ]]'
check "脚本里没有紧跟全角标点的变量" '! LC_ALL=C grep -nE '"'"'\$[A-Za-z_]+[^ -~]'"'"' "$here"/*.sh'
echo "通过"
