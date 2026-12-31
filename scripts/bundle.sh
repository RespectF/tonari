# 把编译好的程序装进一个 App。自己编译（pet.sh）和打下载包（release.sh）共用。
APP_VERSION=0.10.0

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
  <key>CFBundleExecutable</key><string>DeskPet</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$APP_VERSION</string>
  <key>LSMinimumSystemVersion</key><string>15.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppleEventsUsageDescription</key><string>你让她写备忘录、加待办时会用到，每次都会先问你。</string>
</dict></plist>
PLIST
}
