#!/bin/bash
# 桌宠的构建和启停：pet.sh start | stop | status | rebuild | autostart
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/common.sh"
source_dir="$here/../app"
# 下载版自带的插件里没有源码：只管叫出来和收回去，不编译
has_source() { [ -d "$source_dir/Sources" ]; }
if has_source; then . "$here/bundle.sh"; fi
stamp="$PET_HOME/build-stamp"
log="$PET_HOME/build.log"
quit_flag="$PET_HOME/quit-by-user"
lock="$PET_HOME/build.lock"

running_pid() { pgrep -xf "$PET_BIN" | head -1 || true; }
# 不管是自己编译的还是下载的，只要有一只在桌面上就算
any_pid() { pgrep -f '/Contents/MacOS/DeskPet$' | head -1 || true; }

# 「应用程序」里装好的发布版；自己编译的带着 LinzhuoSource，不算
installed_release() {
  local app
  [ -z "${DESKPET_HOME:-}" ] || return 0
  for app in "/Applications/邻桌.app" "$HOME/Applications/邻桌.app"; do
    [ "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist" 2>/dev/null)" = local.desk-pet ] || continue
    plutil -extract LinzhuoSource raw "$app/Contents/Info.plist" >/dev/null 2>&1 || { echo "$app"; return 0; }
  done
}

# 本机芯片对应的 Node 取过没有。没取过就不带共用核心，别的都一样
chip() { [ "$(uname -m)" = arm64 ] && echo arm64 || echo x64; }
has_node() { [ -x "$(node_folder "$(chip)")/node" ]; }

source_hash() {
  (cd "$source_dir" && {
    find Package.swift Sources Assets -type f ! -name '.*' -print0
    if has_node; then find ../core/package.json ../core/src -type f ! -name '.*' -print0; fi
  } | LC_ALL=C sort -z | xargs -0 shasum | { cat; if has_node; then echo "$NODE_VERSION"; fi; } | shasum | cut -d' ' -f1)
}

is_current() { [ -x "$PET_BIN" ] && [ "$(cat "$stamp" 2>/dev/null || true)" = "$(source_hash)" ]; }

# mkdir 当锁，防止几个会话或手动操作同时编译；十分钟以上的旧锁视为失效
try_lock() {
  mkdir -p "$PET_HOME"
  find "$lock" -maxdepth 0 -mmin +10 -exec rmdir {} \; 2>/dev/null || true
  mkdir "$lock" 2>/dev/null || return 1
  trap 'rmdir "$lock" 2>/dev/null || true' EXIT
}

wait_lock() {
  for _ in $(seq 600); do
    if try_lock; then return 0; fi
    sleep 0.2
  done
  echo "另一个编译一直没结束。确认没有在编译后，删掉 $lock 再试" >&2
  return 1
}

# 有固定签名就用它，更新后授权还在；没有就用临时签名，每次更新系统都当成新程序
sign() {
  local identity
  identity="$(signing_identity || true)"
  if [ -n "$identity" ]; then
    if codesign --force --sign "$identity" "$1" 2>>"$log"; then return 0; fi
    echo "固定签名没用上（钥匙串没放行），这次先用临时签名，录屏等权限要重新授权" >&2
  fi
  codesign --force --sign - "$1" 2>>"$log"
}

build() {
  command -v swift >/dev/null || { echo "需要先安装 Xcode 或命令行工具：xcode-select --install" >&2; return 1; }
  local scratch="$PET_HOME/build" hash
  hash="$(source_hash)"
  swift build -c release --package-path "$source_dir" --scratch-path "$scratch" --product DeskPet >"$log" 2>&1 \
    || { echo "编译失败，日志在 $log" >&2; tail -5 "$log" >&2; return 1; }

  local staging="$PET_HOME/DeskPet.app.new"
  assemble_app "$staging" "$scratch/release/DeskPet" "$source_dir/Assets"
  if has_node; then add_core "$staging" "$(chip)"
  elif [ -d "$project/.build/node" ]; then echo "没有这一版要用的 Node（${NODE_VERSION}），这次不带共用核心。运行 scripts/fetch-node.sh 取来再编译" >&2; fi
  # 设置里“复制安装命令”要知道脚本在哪
  plutil -insert LinzhuoSource -string "$(cd "$here/.." && pwd)" "$staging/Contents/Info.plist"
  sign "$staging"
  rm -rf "$PET_APP"
  mv "$staging" "$PET_APP"
  echo "$hash" >"$stamp"
}

stop() {
  local pid
  pid="$(running_pid)"
  [ -n "$pid" ] || return 0
  kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 30); do
    [ -n "$(running_pid)" ] || return 0
    sleep 0.1
  done
  echo "桌宠没有响应退出（进程 ${pid}）" >&2
  return 1
}

start() {
  wait_lock
  if ! is_current; then
    echo "正在编译桌宠，首次大约一分钟……"
    build
    stop
  fi
  rm -f "$quit_flag"
  if [ -n "$(running_pid)" ]; then echo "桌宠已经在桌面上了"; return 0; fi
  open -g "$PET_APP"
  echo "桌宠出来了"
}

# 打开发布版：知道在哪就按位置，不知道就按程序标识去找
open_release() { if [ -n "$release" ]; then open -g "$release"; else open -g -b local.desk-pet; fi; }

# 下载版：App 由用户放在「应用程序」里
packaged() {
  local pid
  pid="$(any_pid)"
  case "$1" in
    start)
      rm -f "$quit_flag"
      if [ -n "$pid" ]; then echo "桌宠已经在桌面上了"; return 0; fi
      open_release 2>/dev/null || { echo "没找到「邻桌」，把它放进「应用程序」再试" >&2; return 1; }
      echo "桌宠出来了" ;;
    stop) mkdir -p "$PET_HOME"; touch "$quit_flag"; [ -z "$pid" ] || kill -TERM "$pid"; echo "桌宠回窝了" ;;
    status) [ -n "$pid" ] && echo "在桌面上（进程 ${pid}）" || echo "没在运行"; echo "数据目录：$PET_HOME" ;;
    rebuild) echo "下载版不用编译，更新时到 https://github.com/RespectF/tonari/releases 下载新的" ;;
    autostart)
      [ "$(uname)" = Darwin ] && [ -z "${DESKPET_CHILD:-}" ] && [ ! -e "$quit_flag" ] && [ -z "$pid" ] || return 0
      open_release >/dev/null 2>&1 || true ;;
    *) echo "用法：pet.sh start | stop | status" >&2; return 2 ;;
  esac
}

release="$(installed_release)"
if ! has_source; then packaged "${1:-start}"; exit; fi
# 装了发布版就用它，不然会和源码版抢同一份数据；要跑源码版用 rebuild
if [ -n "$release" ] && [ "${1:-start}" != rebuild ]; then
  packaged "${1:-start}"
  [ "${1:-start}" = autostart ] || echo "使用已安装的发布版：${release}。运行源码版用 pet.sh rebuild"
  exit
fi

case "${1:-start}" in
  start) start ;;
  stop) mkdir -p "$PET_HOME"; touch "$quit_flag"; stop; echo "桌宠回窝了" ;;
  rebuild)
    if [ -n "$(any_pid)" ] && [ -z "$(running_pid)" ]; then echo "发布版正在运行，先退出再运行源码版" >&2; exit 1; fi
    rm -f "$stamp"; start ;;
  status)
    pid="$(running_pid)"
    [ -n "$pid" ] && echo "在桌面上（进程 ${pid}）" || echo "没在运行"
    is_current && echo "程序是最新的" || echo "程序需要编译"
    codesign -d -r- "$PET_APP" 2>&1 | grep -q 'certificate leaf' && echo "用的是固定签名" || echo "用的是临时签名，运行 sign-setup.sh 可以固定下来"
    echo "数据目录：$PET_HOME" ;;
  autostart)
    # SessionStart 时调用：不输出、不阻塞会话；用户主动退出过就不打扰
    [ "$(uname)" = Darwin ] && [ -z "${DESKPET_CHILD:-}" ] || exit 0
    mkdir -p "$PET_HOME"
    [ ! -e "$quit_flag" ] && [ -z "$(any_pid)" ] || exit 0
    # 已有程序就直接用，不比对源码：插件缓存里的源码可能比手动编译的旧。更新后手动 start 一次即可
    if [ -x "$PET_BIN" ]; then
      open -g "$PET_APP" >/dev/null 2>&1 || true
      exit 0
    fi
    # 首次编译放后台；编译期间用户喊停，就不再弹出来
    ( try_lock || exit 0; build; [ -e "$quit_flag" ] || open -g "$PET_APP" ) </dev/null >>"$PET_HOME/autostart.log" 2>&1 &
    disown ;;
  *) echo "用法：pet.sh start | stop | status | rebuild" >&2; exit 2 ;;
esac
