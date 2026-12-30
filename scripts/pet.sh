#!/bin/bash
# 桌宠的构建和启停：pet.sh start | stop | status | rebuild | autostart
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/common.sh"
source_dir="$here/../app"
stamp="$PET_HOME/build-stamp"
log="$PET_HOME/build.log"
quit_flag="$PET_HOME/quit-by-user"
lock="$PET_HOME/build.lock"

running_pid() { pgrep -xf "$PET_BIN" | head -1 || true; }

source_hash() {
  (cd "$source_dir" && find Package.swift Sources Assets -type f ! -name '.*' -print0 | LC_ALL=C sort -z | xargs -0 shasum | shasum | cut -d' ' -f1)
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
  rm -rf "$staging"
  mkdir -p "$staging/Contents/MacOS" "$staging/Contents/Resources"
  cp -R "$source_dir/Assets/" "$staging/Contents/Resources/"
  cp "$scratch/release/DeskPet" "$staging/Contents/MacOS/DeskPet"
  cat >"$staging/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>local.desk-pet</string>
  <key>CFBundleName</key><string>邻桌</string>
  <key>CFBundleDisplayName</key><string>邻桌</string>
  <key>CFBundleExecutable</key><string>DeskPet</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.8.2</string>
  <key>LSMinimumSystemVersion</key><string>15.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppleEventsUsageDescription</key><string>你让她写备忘录、加待办时会用到，每次都会先问你。</string>
</dict></plist>
PLIST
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
  echo "桌宠没有响应退出（进程 $pid）" >&2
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

case "${1:-start}" in
  start) start ;;
  stop) mkdir -p "$PET_HOME"; touch "$quit_flag"; stop; echo "桌宠回窝了" ;;
  rebuild) rm -f "$stamp"; start ;;
  status)
    pid="$(running_pid)"
    [ -n "$pid" ] && echo "在桌面上（进程 $pid）" || echo "没在运行"
    is_current && echo "程序是最新的" || echo "程序需要编译"
    codesign -d -r- "$PET_APP" 2>&1 | grep -q 'certificate leaf' && echo "用的是固定签名" || echo "用的是临时签名，运行 sign-setup.sh 可以固定下来"
    echo "数据目录：$PET_HOME" ;;
  autostart)
    # SessionStart 时调用：不输出、不阻塞会话；用户主动退出过就不打扰
    [ "$(uname)" = Darwin ] && [ -z "${DESKPET_CHILD:-}" ] || exit 0
    mkdir -p "$PET_HOME"
    [ ! -e "$quit_flag" ] && [ -z "$(running_pid)" ] || exit 0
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
