# 把编译好的程序装进一个 App。自己编译（pet.sh）和打下载包（release.sh）共用。
APP_VERSION=0.14.0
# 共用核心用的 Node，由 fetch-node.sh 取来放在构建缓存里
NODE_VERSION=v26.15.1
project="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
node_folder() { echo "$project/.build/node/$NODE_VERSION-$1"; }

# assemble_app <App 路径> <可执行文件> <立绘目录>
assemble_app() {
  local app="$1" binary="$2" assets="$3"
  rm -rf "$app"
  mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
  cp -R "$assets/" "$app/Contents/Resources/"
  cp "$binary" "$app/Contents/MacOS/DeskPet"
  cat >"$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>local.desk-pet</string>
  <key>CFBundleName</key><string>邻桌</string>
  <key>CFBundleDisplayName</key><string>邻桌</string>
  <key>CFBundleDevelopmentRegion</key><string>zh-Hans</string>
  <key>CFBundleLocalizations</key><array><string>zh-Hans</string><string>zh-Hant</string><string>en</string><string>ja</string></array>
  <key>LSHasLocalizedDisplayName</key><true/>
  <key>CFBundleExecutable</key><string>DeskPet</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$APP_VERSION</string>
  <key>LSMinimumSystemVersion</key><string>15.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppleEventsUsageDescription</key><string>你让她写备忘录、加待办时会用到，每次都会先问你。</string>
  <key>NSCalendarsFullAccessUsageDescription</key><string>你让她看日程时会用到，只看不改。</string>
</dict></plist>
PLIST
  localize "$app" zh-Hans 邻桌 "你让她写备忘录、加待办时会用到，每次都会先问你。" "你让她看日程时会用到，只看不改。"
  localize "$app" zh-Hant 鄰桌 "你請她寫備忘錄、加待辦事項時會用到，每次都會先問你。" "你請她看行程時會用到，只看不改。"
  localize "$app" en Linzhuo "Used when you ask her to write a note or add a to-do. She checks with you first every time." "Used when you ask her about your schedule. She only reads it and never changes anything."
  localize "$app" ja Linzhuo "メモを書いたり、リマインダーを追加したりするときに使います。毎回、先に確認します。" "予定を聞いたときに使います。見るだけで、変更はしません。"
}

# 把共用核心和它要用的 Node 放进 App：add_core <App 路径> <arm64|x64>。
# Node 保持官方原样，不去符号、不重签：它自带的签名是苹果认证过的，动一下就作废
add_core() {
  local contents="$1/Contents" node
  node="$(node_folder "$2")"
  [ -x "$node/node" ] || { echo "还没取 Node，先运行 scripts/fetch-node.sh $2" >&2; return 1; }
  # 取来之后也可能坏掉或被换掉，放进 App 之前再认一遍是不是 Node 官方签的
  codesign --verify --strict -R='anchor apple generic and certificate leaf[subject.OU] = "HX7739G8FX"' "$node/node" 2>/dev/null \
    || { echo "缓存里的 Node 不对，删掉 $node 再重新取" >&2; return 1; }
  mkdir -p "$contents/Helpers" "$contents/Resources/Core"
  # -c：同一块盘上不真的复制 140 MB
  cp -c "$node/node" "$contents/Helpers/node"
  cp "$node/LICENSE" "$contents/Resources/Core/NODE-LICENSE"
  cp -R "$project/core/package.json" "$project/core/src" "$contents/Resources/Core/"
}

# 系统自己显示的名字和授权说明：localize <App 路径> <语言> <名字> <操作备忘录、提醒事项的说明> <看日历的说明>
localize() {
  local folder="$1/Contents/Resources/$2.lproj"
  mkdir -p "$folder"
  printf '"%s" = "%s";\n' CFBundleName "$3" CFBundleDisplayName "$3" NSAppleEventsUsageDescription "$4" NSCalendarsFullAccessUsageDescription "$5" >"$folder/InfoPlist.strings"
}
