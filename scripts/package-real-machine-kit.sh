#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
VERSION=$(python3 -c 'import json; print(json.load(open("package.json"))["version"])')
[[ "$VERSION" == "1.0.12" ]] || { echo "本检测包生成器只验收 1.0.12，当前为 $VERSION" >&2; exit 1; }
RELEASE="$ROOT/release"
FULL_NAME="HarnessShare-release-macOS-$VERSION.zip"
FULL="$RELEASE/$FULL_NAME"
EXPECTED_FULL="71f4be71ab87b223b8292c98ed395b546545dd2b92b6594d95f35e75acc4019e"
[[ -f "$FULL" ]] || { echo "缺少最终完整合集：$FULL" >&2; exit 1; }
ACTUAL_FULL=$(shasum -a 256 "$FULL" | awk '{print $1}')
[[ "$ACTUAL_FULL" == "$EXPECTED_FULL" ]] || { echo "最终完整合集哈希已改变，拒绝组装检测包" >&2; exit 1; }
GUIDE="$ROOT/validation/AGENT-REAL-MACHINE-GUIDE-ZH-CN.md"
EVIDENCE_SCRIPT="$ROOT/validation/real-machine-evidence.mjs"
[[ -f "$GUIDE" && -f "$EVIDENCE_SCRIPT" ]] || { echo "缺少指南或证据脚本" >&2; exit 1; }
EXPECTED_TGZ="8401dca08d91d80e75099318d0bf12953b9288eb075adcc5836a8ce90663e489"
EXPECTED_NATIVE="e5893e24c445c45d0f37553b27b42ecb76d9f2b6c12d78bc673c915f3d3982a5"
assert_guide_hash() {
  local name="$1" hash="$2"
  if ! printf '| `%s` | `%s` |\n' "$name" "$hash" | /usr/bin/grep -Fq -f - "$GUIDE"; then
    echo "指南中的 $name 哈希与最终归档不一致，拒绝组装检测包" >&2
    exit 1
  fi
}
assert_guide_hash "$FULL_NAME" "$EXPECTED_FULL"
assert_guide_hash "dsh-harness-share-$VERSION.tgz" "$EXPECTED_TGZ"
assert_guide_hash "HarnessShare-native-macOS-$VERSION.zip" "$EXPECTED_NATIVE"

STAGE="$ROOT/.private/real-machine-test-kit-staging"
KIT_NAME="HarnessShare-real-machine-test-kit-$VERSION-r1"
KIT_DIR="$STAGE/$KIT_NAME"
OUTPUT="$RELEASE/$KIT_NAME.zip"
[[ "$STAGE" == "$ROOT/.private/real-machine-test-kit-staging" ]] || { echo "暂存路径异常" >&2; exit 1; }
rm -rf "$STAGE"
mkdir -p "$KIT_DIR/validation"
cp "$GUIDE" "$KIT_DIR/START-HERE-ZH-CN.md"
cp "$EVIDENCE_SCRIPT" "$KIT_DIR/validation/real-machine-evidence.mjs"
ditto "$FULL" "$KIT_DIR/$FULL_NAME"
chmod 644 "$KIT_DIR/START-HERE-ZH-CN.md" "$KIT_DIR/validation/real-machine-evidence.mjs" "$KIT_DIR/$FULL_NAME"
(
  cd "$KIT_DIR"
  shasum -a 256 "START-HERE-ZH-CN.md" "$FULL_NAME" "validation/real-machine-evidence.mjs" > KIT-CONTENTS-SHA256SUMS
  shasum -a 256 -c KIT-CONTENTS-SHA256SUMS
)

HOME_PREFIX="/$(printf 'Users')/"
PRIVATE_USER=$(stat -f%Su "$ROOT")
if grep -RInE --exclude="$FULL_NAME" -- "$HOME_PREFIX|$PRIVATE_USER|Bearer [A-Za-z0-9._-]{48,}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}" "$KIT_DIR"; then
  echo "检测包文本含本机路径、用户名、凭证或 UUID" >&2; exit 1;
fi
if grep -RIlE --exclude="$FULL_NAME" -- '\.private/|/Desktop/|Library/Application Support/DeepSeekHarness' "$KIT_DIR"; then
  echo "检测包含私密路径、配置或业务标识" >&2; exit 1;
fi

rm -f "$OUTPUT"
ditto -c -k --norsrc --keepParent "$KIT_DIR" "$OUTPUT"
unzip -tq "$OUTPUT" >/dev/null
if unzip -Z1 "$OUTPUT" | grep -E '(^|/)(\.private|work|incoming|node_modules|\.git|\.backups|config\.json)(/|$)' ; then
  echo "检测包含禁止目录或配置" >&2; exit 1;
fi
KIT_SHA=$(shasum -a 256 "$OUTPUT" | awk '{print $1}')
(
  cd "$RELEASE"
  printf '%s  %s\n' "$KIT_SHA" "$KIT_NAME.zip" > REAL-MACHINE-TEST-KIT-SHA256SUMS
  shasum -a 256 -c SHA256SUMS
  shasum -a 256 -c REAL-MACHINE-TEST-KIT-SHA256SUMS
)
rm -rf "$STAGE"
printf 'REAL_MACHINE_TEST_KIT_PASS\n%s\nSHA-256: %s\n' "$OUTPUT" "$KIT_SHA"
