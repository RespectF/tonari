#!/bin/bash
# 取共用核心要用的 Node，放进构建缓存：fetch-node.sh [arm64|x64 ...]，不写就两种都取。
# 只认下面写死的版本和校验值，对不上就不用。换版本时两样一起改，校验值抄自 https://nodejs.org/dist/<版本>/SHASUMS256.txt
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/bundle.sh"

checksum() {
  case "$1" in
    arm64) echo 6c0bb15defe2f5ce840456c1fbb47a9e53a5783ae6a6da0014b73bb81f0d2d20 ;;
    x64) echo ebe87985d5839d0a8e44eadaab59b7beb8c06e5f76edd492c3f00c4859311fc9 ;;
    *) echo "不认识的芯片：$1" >&2; return 2 ;;
  esac
}

fetch() {
  local arch="$1" name="node-$NODE_VERSION-darwin-$1" expected folder work
  expected="$(checksum "$arch")"
  folder="$(node_folder "$arch")"
  [ -x "$folder/node" ] && return 0
  # 和缓存放在同一块盘上，最后改个名就到位，不会留下拷到一半的
  mkdir -p "$(dirname "$folder")"
  work="$(mktemp -d "$(dirname "$folder")/.fetching.XXXXXX")"
  echo "下载 $name ……" >&2
  if ! curl --fail --silent --show-error --location --proto '=https' --max-time 600 -o "$work/node.tar.xz" "https://nodejs.org/dist/$NODE_VERSION/$name.tar.xz"; then
    rm -rf "$work"; echo "没下载成，检查一下网络" >&2; return 1
  fi
  if [ "$(shasum -a 256 "$work/node.tar.xz" | cut -d' ' -f1)" != "$expected" ]; then
    rm -rf "$work"; echo "$name 的校验值对不上，没有使用" >&2; return 1
  fi
  # 只要程序和许可证，npm、头文件、说明都不带
  tar -xJf "$work/node.tar.xz" -C "$work" --strip-components 1 "$name/bin/node" "$name/LICENSE"
  mkdir "$work/ready"
  mv "$work/LICENSE" "$work/bin/node" "$work/ready/"
  rm -rf "$folder"
  mv "$work/ready" "$folder"
  rm -rf "$work"
}

[ $# -gt 0 ] || set -- arm64 x64
for arch in "$@"; do fetch "$arch"; done
