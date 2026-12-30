# 桌宠在本机的数据目录，与 app 里的 PetPaths 保持一致
PET_HOME="${DESKPET_HOME:-$HOME/Library/Application Support/DeskPet}"
PET_APP="$PET_HOME/DeskPet.app"
PET_BIN="$PET_APP/Contents/MacOS/DeskPet"

# 本机固定签名在钥匙串里的名字，由 sign-setup.sh 创建
SIGN_NAME="Linzhuo Local Signing"
# 有就输出它的指纹，没有就什么也不输出
signing_identity() { security find-identity -p codesigning 2>/dev/null | awk -v name="\"$SIGN_NAME\"" '!found && index($0, name) {print $2; found = 1}'; }
