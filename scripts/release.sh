#!/bin/bash
# 打免编译的下载包：release.sh [输出目录] [arm64|x64]。自带编程助手的插件。
# 不写芯片：苹果芯片和 Intel 都能用，不带共用核心。写了芯片：只给这种芯片用，带上共用核心（Node 一份就有 140 MB，两种放一起太大）。
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/common.sh"
. "$here/bundle.sh"
root="$(cd "$here/.." && pwd)"
out="$root/dist"
chip=""
for word in "$@"; do case "$word" in arm64|x64) chip="$word" ;; *) out="$word" ;; esac; done
case "$chip" in
  "") archs=(--arch arm64 --arch x86_64) suffix=mac title="苹果芯片 + Intel" ;;
  arm64) archs=(--arch arm64) suffix=mac-apple title="苹果芯片" ;;
  x64) archs=(--arch x86_64) suffix=mac-intel title="Intel" ;;
esac
[ -z "$chip" ] || "$here/fetch-node.sh" "$chip"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

in_plugin="$(plutil -extract version raw "$root/.claude-plugin/plugin.json")"
[ "$in_plugin" = "$APP_VERSION" ] || { echo "版本号对不上：plugin.json 是 ${in_plugin}，bundle.sh 是 $APP_VERSION" >&2; exit 1; }

echo "编译（${title}）……"
swift build -c release "${archs[@]}" --package-path "$root/app" --scratch-path "$work/build" --product DeskPet >"$work/build.log" 2>&1 \
  || { tail -20 "$work/build.log" >&2; exit 1; }
binary="$(swift build -c release "${archs[@]}" --package-path "$root/app" --scratch-path "$work/build" --show-bin-path)/DeskPet"

# 去掉只有调试才用的符号，程序小一半
strip -rSTx "$binary" 2>/dev/null

app="$work/邻桌.app"
assemble_app "$app" "$binary" "$root/app/Assets"
plugin="$app/Contents/Resources/Plugin"
mkdir -p "$plugin/scripts"
cp -R "$root/.claude-plugin" "$root/.codex-plugin" "$root/commands" "$root/hooks" "$root/integrations" "$plugin/"
cp "$here/common.sh" "$here/connect.sh" "$here/pet.sh" "$here/report.sh" "$plugin/scripts/"
[ -z "$chip" ] || add_core "$app" "$chip"
cp "$root/LICENSE" "$root/ARTWORK-LICENSE.md" "$app/Contents/Resources/"
find "$app" -name .DS_Store -delete
xattr -cr "$app"

# 自动更新只认发布证书；用别的签名打的包，用户更新不了。不是苹果认证，首次打开要手动放行
identity="$(signing_identity || true)"
codesign --force --sign "${identity:--}" "$app"
codesign --verify --deep --strict "$app"
certificate="$(sed -n 's/.*certificate = "\([0-9a-f]\{40\}\)".*/\1/p' "$root/app/Sources/PetCore/AppSwap.swift")"
if [ -z "${ALLOW_OTHER_SIGNATURE:-}" ] && ! codesign --verify -R="identifier \"local.desk-pet\" and certificate leaf = H\"$certificate\"" "$app"; then
  echo "签名不是发布证书，已安装的版本无法更新到这个包。自用可加 ALLOW_OTHER_SIGNATURE=1" >&2
  exit 1
fi

mkdir -p "$out"
package="$out/Linzhuo-$APP_VERSION-$suffix.zip"
rm -f "$package"
ditto -c -k --sequesterRsrc --keepParent "$app" "$package"
echo "$package"
shasum -a 256 "$package" | cut -d' ' -f1
