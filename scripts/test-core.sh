#!/bin/bash
# 整包试共用核心：test-core.sh <release.sh 打出来的 zip>。桌面上会多出一只她，一分钟后自己收走；数据用临时目录，不碰真实的。
set -uo pipefail
zip="${1:?要给一个安装包}"
work="$(mktemp -d)"
pet=""
finish() { [ -z "$pet" ] || kill -9 "$pet" 2>/dev/null; pkill -9 -f "^$work/" 2>/dev/null; rm -rf "$work"; }
trap finish EXIT
failures=0
check() { if [ "$2" = "$3" ]; then echo "通过  $1"; else echo "失败  $1：期望「$3」，实际「$2」"; failures=$((failures + 1)); fi; }
# 等到有结果，最多十秒
until_some() { for _ in $(seq 100); do "$@" | grep -q . && break; sleep 0.1; done; "$@"; }
until_none() { for _ in $(seq 100); do "$@" | grep -q . || break; sleep 0.1; done; "$@"; }

ditto -x -k "$zip" "$work"
app="$(find "$work" -maxdepth 1 -name '*.app' | head -1)"
node="$app/Contents/Helpers/node"
check "整个 App 的签名有效" "$(codesign --verify --deep --strict "$app" 2>&1)" ""
check "Node 还是官方签名" "$(codesign -dvv "$node" 2>&1 | grep -c 'Node.js Foundation (HX7739G8FX)')" 1
check "两个程序是同一种芯片" "$(lipo -archs "$node")" "$(lipo -archs "$app/Contents/MacOS/DeskPet")"
check "带着 Node 的许可证" "$([ -s "$app/Contents/Resources/Core/NODE-LICENSE" ] && echo 有)" 有

# 同一个标识只能开一份，正在桌面上的那只不能动，所以给试用的换个标识
plutil -replace CFBundleIdentifier -string local.desk-pet.core-test "$app/Contents/Info.plist"
codesign --force --sign - "$app" 2>/dev/null
export DESKPET_HOME="$work/home"
mkdir -p "$DESKPET_HOME"
core_pid() { pgrep -f "^$node "; }
open_pet() { "$app/Contents/MacOS/DeskPet" >/dev/null 2>&1 & pet=$!; }

open_pet
first="$(until_some core_pid)"
check "打开 App，核心跟着起来" "$([ -n "$first" ] && echo 起来了)" 起来了
check "核心是她的子进程" "$(ps -o ppid= -p "$first" | tr -d ' ')" "$pet"
sleep 2
echo "      内存：核心 $(ps -o rss= -p "$first" | awk '{printf "%.0f", $1 / 1024}') MB，她自己 $(ps -o rss= -p "$pet" | awk '{printf "%.0f", $1 / 1024}') MB"

kill -9 "$first"
until_none ps -o pid= -p "$first" >/dev/null
second="$(until_some core_pid)"
check "核心被强行结束，换了新的" "$([ -n "$second" ] && [ "$second" != "$first" ] && echo 换了)" 换了
check "她没受影响" "$(ps -o pid= -p "$pet" | tr -d ' ')" "$pet"

# 假装电脑睡了一觉：两个一起冻住 35 秒（比两次心跳的间隔长），她先醒、核心晚 3 秒醒
# 先等它打完招呼：正好冻在启动那一下的，醒来会换个新的，那是另一回事
sleep 2
kill -STOP "$second" "$pet"; sleep 35; kill -CONT "$pet"; sleep 3; kill -CONT "$second"; sleep 12
check "冻住再放开，还是原来那个核心" "$(core_pid)" "$second"

{ kill -9 "$pet"; wait "$pet"; } 2>/dev/null
check "她被强行结束，核心也跟着退出" "$(until_none core_pid)" ""

open_pet
until_some core_pid >/dev/null
check "交代的事有地方记，别人读不了" "$(stat -f %Lp "$DESKPET_HOME/tasks" 2>/dev/null)" 700
{ kill -TERM "$pet"; wait "$pet"; } 2>/dev/null
check "正常退出，不留下核心" "$(core_pid)" ""

echo '{"tasks":false}' > "$DESKPET_HOME/config.json"
open_pet
sleep 4
check "关掉「在后台办交代的事」，核心就不启动" "$(core_pid)" ""
check "她照常在" "$(ps -o pid= -p "$pet" | tr -d ' ')" "$pet"

echo
[ "$failures" = 0 ] && echo "全部通过" || { echo "$failures 项没通过"; exit 1; }
