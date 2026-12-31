#!/bin/bash
# 给本机的桌宠建一个固定签名（跑一次就够）。更新后系统还认得她，录屏、自动化、钥匙串的授权不会作废。
# 证书是自己签发的，只用来证明“和上次是同一个程序”，不改系统的信任设置；私钥只在登录钥匙串里，不能导出。
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/common.sh"

if [ -n "$(signing_identity)" ]; then echo "已经有固定签名了：$SIGN_NAME"; exit 0; fi

umask 077
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cat >"$work/cert.conf" <<CONF
[req]
distinguished_name = name
x509_extensions = usage
prompt = no
[name]
CN = $SIGN_NAME
[usage]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
CONF
/usr/bin/openssl req -x509 -newkey rsa:2048 -sha256 -days 3650 -nodes -config "$work/cert.conf" -keyout "$work/key.pem" -out "$work/cert.pem" 2>/dev/null
pass="$(/usr/bin/openssl rand -hex 16)"
PASS="$pass" /usr/bin/openssl pkcs12 -export -name "$SIGN_NAME" -inkey "$work/key.pem" -in "$work/cert.pem" -passout env:PASS -out "$work/identity.p12"
# -x：私钥不能再导出；-T：只允许系统的 codesign 用它
security import "$work/identity.p12" -k "$HOME/Library/Keychains/login.keychain-db" -f pkcs12 -x -T /usr/bin/codesign -P "$pass" >/dev/null
[ -n "$(signing_identity)" ] || { echo "证书没存进钥匙串" >&2; exit 1; }
echo "固定签名建好了：${SIGN_NAME}。第一次用它签名时系统会问一次，输入开机密码后点「始终允许」。"
