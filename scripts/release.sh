#!/bin/bash
# 打免编译的下载包：release.sh [输出目录]。苹果芯片和 Intel 都能用，自带编程助手的插件。
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/common.sh"
. "$here/bundle.sh"
root="$(cd "$here/.." && pwd)"
out="${1:-$root/dist}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

in_plugin="$(plutil -extract version raw "$root/.claude-plugin/plugin.json")"
[ "$in_plugin" = "$APP_VERSION" ] || { echo "版本号对不上：plugin.json 是 ${in_plugin}，bundle.sh 是 $APP_VERSION" >&2; exit 1; }

echo "编译（苹果芯片 + Intel）……"
swift build -c release --arch arm64 --arch x86_64 --package-path "$root/app" --scratch-path "$work/build" --product DeskPet >"$work/build.log" 2>&1 \
  || { tail -20 "$work/build.log" >&2; exit 1; }
binary="$(swift build -c release --arch arm64 --arch x86_64 --package-path "$root/app" --scratch-path "$work/build" --show-bin-path)/DeskPet"

# 去掉只有调试才用的符号，程序小一半
strip -rSTx "$binary" 2>/dev/null

app="$work/邻桌.app"
assemble_app "$app" "$binary" "$root/app/Assets"
plugin="$app/Contents/Resources/Plugin"
mkdir -p "$plugin/scripts"
cp -R "$root/.claude-plugin" "$root/.codex-plugin" "$root/commands" "$root/hooks" "$root/integrations" "$plugin/"
cp "$here/common.sh" "$here/connect.sh" "$here/pet.sh" "$here/report.sh" "$plugin/scripts/"
cp "$root/LICENSE" "$root/ARTWORK-LICENSE.md" "$app/Contents/Resources/"
find "$app" -name .DS_Store -delete
xattr -cr "$app"

# 固定签名能让用户更新后不用重新授权；没有就用临时签名。两种都不是苹果认证，首次打开要手动放行
identity="$(signing_identity || true)"
codesign --force --sign "${identity:--}" "$app"
codesign --verify --deep --strict "$app"

mkdir -p "$out"
package="$out/Linzhuo-$APP_VERSION-mac.zip"
rm -f "$package"
ditto -c -k --sequesterRsrc --keepParent "$app" "$package"
echo "$package"
shasum -a 256 "$package" | cut -d' ' -f1
