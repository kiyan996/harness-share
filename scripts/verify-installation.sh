#!/bin/bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
MODE="${1:-verify}"
APP="${HARNESS_SHARE_APP:-}"
TGZ="${HARNESS_SHARE_BUNDLE:-}"
NATIVE_ZIP="${HARNESS_SHARE_NATIVE_ZIP:-}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/harness-share-verify.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
VERSION=""
clear_forbidden_xattrs() {
  local target="$1"
  xattr -cr "$target"
  # ditto can preserve FinderInfo/File Provider metadata that codesign rejects.
  /usr/bin/find "$target" \
    -exec xattr -d com.apple.FinderInfo {} \; \
    -exec xattr -d com.apple.ResourceFork {} \; \
    -exec xattr -d com.apple.fileprovider.fpfs#P {} \; 2>/dev/null || true
}
if [[ -f "$ROOT/package.json" ]]; then
  VERSION="$(plutil -extract version raw "$ROOT/package.json" 2>/dev/null || true)"
  if [[ -z "$VERSION" ]]; then
    VERSION="$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT/package.json" | head -n 1)"
  fi
fi
if [[ -z "$TGZ" && -n "$VERSION" ]]; then
  for CANDIDATE in "$ROOT/release/dsh-harness-share-$VERSION.tgz" "$ROOT/dist/dsh-harness-share-$VERSION.tgz" "$ROOT/dsh-harness-share-$VERSION.tgz"; do
    [[ -f "$CANDIDATE" ]] && TGZ="$CANDIDATE"
  done
fi
if [[ -z "$NATIVE_ZIP" && -n "$VERSION" ]]; then
  for CANDIDATE in "$ROOT/release/HarnessShare-native-macOS-$VERSION.zip" "$ROOT/dist/HarnessShare-native-macOS-$VERSION.zip" "$ROOT/HarnessShare-native-macOS-$VERSION.zip"; do
    [[ -f "$CANDIDATE" ]] && NATIVE_ZIP="$CANDIDATE"
  done
fi
if [[ -z "$TGZ" ]]; then
  shopt -s nullglob
  CANDIDATES=("$ROOT"/dsh-harness-share-*.tgz "$ROOT"/release/dsh-harness-share-*.tgz "$ROOT"/dist/dsh-harness-share-*.tgz)
  shopt -u nullglob
  [[ "${#CANDIDATES[@]}" -le 1 ]] || { echo "Multiple DSH bundles found; set HARNESS_SHARE_BUNDLE to the exact .tgz." >&2; exit 2; }
  [[ "${#CANDIDATES[@]}" -eq 1 ]] && TGZ="${CANDIDATES[0]}"
fi
if [[ -z "$NATIVE_ZIP" ]]; then
  shopt -s nullglob
  CANDIDATES=("$ROOT"/HarnessShare-native-macOS-*.zip "$ROOT"/release/HarnessShare-native-macOS-*.zip "$ROOT"/dist/HarnessShare-native-macOS-*.zip)
  shopt -u nullglob
  [[ "${#CANDIDATES[@]}" -le 1 ]] || { echo "Multiple native archives found; set HARNESS_SHARE_NATIVE_ZIP to the exact ZIP." >&2; exit 2; }
  [[ "${#CANDIDATES[@]}" -eq 1 ]] && NATIVE_ZIP="${CANDIDATES[0]}"
fi
if [[ -z "$APP" && -n "$NATIVE_ZIP" ]]; then
  mkdir -p "$WORK/native"
  ditto -x -k "$NATIVE_ZIP" "$WORK/native"
  APP="$WORK/native/Harness Share.app"
fi
for CANDIDATE in "$ROOT/dist/Harness Share.app" "$ROOT/Harness Share.app" "/Applications/Harness Share.app"; do
  [[ -z "$APP" && -d "$CANDIDATE" ]] && APP="$CANDIDATE"
done

if [[ "$MODE" == "--install-app" ]]; then
  [[ -n "$APP" ]] || { echo "Unzip the HarnessShare native ZIP first or set HARNESS_SHARE_APP." >&2; exit 1; }
  TARGET="/Applications/Harness Share.app"
  if [[ -d "$TARGET" ]]; then
    BACKUP_DIR="$HOME/Library/Backups/HarnessShare"
    mkdir -p "$BACKUP_DIR"
    BACKUP="$BACKUP_DIR/Harness Share-$(date +%Y%m%d-%H%M%S).app"
    mv "$TARGET" "$BACKUP"
    echo "Previous app moved to a local backup."
  fi
  ditto "$APP" "$TARGET"
  clear_forbidden_xattrs "$TARGET"
  codesign --verify --deep --strict "$TARGET"
  pluginkit -a "$TARGET/Contents/PlugIns/HarnessShareExtension.appex"
  pluginkit -e use -p com.apple.share-services -i dev.harness-share.macos.share-extension
  open -gj -a "$TARGET"
  echo "Native app installed. Install the DSH .tgz through Harness Plugins, then rerun verification."
  APP="$TARGET"
fi

[[ -n "$APP" && -d "$APP" ]] || { echo "Harness Share.app not found; unzip the native archive or install it first." >&2; exit 1; }
[[ -n "$TGZ" ]] || { echo "A dsh-harness-share .tgz was not found beside this script or in release/ or dist/." >&2; exit 1; }
[[ "$(uname -s)" == "Darwin" ]] || { echo "This release supports macOS only." >&2; exit 1; }

codesign --verify --deep --strict "$APP"
for BINARY in "$APP/Contents/MacOS/HarnessShare" "$APP/Contents/PlugIns/HarnessShareExtension.appex/Contents/MacOS/HarnessShareExtension"; do
  lipo -info "$BINARY" | /usr/bin/grep -q 'arm64'
  lipo -info "$BINARY" | /usr/bin/grep -q 'x86_64'
done
SANDBOX="$(codesign -d --entitlements :- "$APP/Contents/PlugIns/HarnessShareExtension.appex" 2>/dev/null | plutil -extract 'com\.apple\.security\.app-sandbox' raw -)"
[[ "$SANDBOX" == "true" ]]

tar -xzf "$TGZ" -C "$WORK"
PACKAGE_VERSION="$(plutil -extract version raw "$WORK/package/package.json")"
[[ -n "$PACKAGE_VERSION" ]]
for PLIST in "$APP/Contents/Info.plist" "$APP/Contents/PlugIns/HarnessShareExtension.appex/Contents/Info.plist"; do
  [[ "$(plutil -extract CFBundleShortVersionString raw "$PLIST")" == "$PACKAGE_VERSION" ]] || {
    echo "Native and DSH package versions do not match." >&2
    exit 1
  }
done
[[ ! -d "$WORK/package/node_modules" ]]
NODE="$(command -v node || true)"
if [[ -z "$NODE" && -x "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/bin/node" ]]; then
  NODE="/Applications/DeepSeek Harness.app/Contents/Resources/runtime/bin/node"
  export DSH_DESKTOP_NODE_EXECUTABLE="/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness"
fi
if [[ -n "$NODE" ]]; then
  "$NODE" "$WORK/package/test/receiver.test.js"
  "$NODE" "$WORK/package/test/client.test.cjs"
else
  echo "Node not found; skipped JS tests (DSH supplies its own runtime for normal operation)."
fi

CONFIG="$HOME/Library/Containers/dev.harness-share.macos.share-extension/Data/Library/Application Support/HarnessShare/config.json"
if [[ "${HARNESS_SHARE_SKIP_HOST:-0}" == "1" ]]; then
  echo "Host health check skipped by HARNESS_SHARE_SKIP_HOST=1."
elif [[ -f "$CONFIG" ]] && command -v plutil >/dev/null; then
  PORT="$(plutil -extract port raw "$CONFIG")"
  TOKEN="$(plutil -extract token raw "$CONFIG")"
  if command -v curl >/dev/null 2>&1; then
    HEALTH="$(printf 'header = "Authorization: Bearer %s"\n' "$TOKEN" | curl --fail --silent --show-error --max-time 10 --config - "http://127.0.0.1:$PORT/health")"
    HEALTH_VERSION="$(plutil -extract version raw - <<<"$HEALTH")"
    HEALTH_MODE="$(plutil -extract mode raw - <<<"$HEALTH")"
    [[ "$HEALTH_VERSION" == "$PACKAGE_VERSION" ]]
    [[ "$HEALTH_MODE" == "draft" ]]
    echo "DSH_HOST_HEALTH_PASS"
  else
    echo "curl not found; host health check skipped. Install the DSH bundle and test manually."
  fi
else
  echo "Host config not found; native structure passed, DSH host health not tested."
fi

if [[ "$MODE" == "--smoke" ]]; then
  [[ -f "$CONFIG" ]] || { echo "Launch the native app and install/enable the DSH plugin before --smoke." >&2; exit 1; }
  command -v curl >/dev/null 2>&1 || { echo "--smoke requires curl." >&2; exit 1; }
  PORT="$(plutil -extract port raw "$CONFIG")"
  TOKEN="$(plutil -extract token raw "$CONFIG")"
  REQUEST_ID="$(uuidgen | tr 'A-F' 'a-f')"
  INCOMING="$(dirname "$CONFIG")/incoming/$REQUEST_ID"
  mkdir -p "$INCOMING"
  printf 'Harness Share installation smoke test. No personal data.\n' > "$INCOMING/HarnessShare-smoke.txt"
  ditto -c -k --norsrc --keepParent "$INCOMING/HarnessShare-smoke.txt" "$INCOMING/HarnessShare-smoke.zip"
  RESPONSE="$(printf 'header = "Authorization: Bearer %s"\n' "$TOKEN" | curl --fail --silent --show-error --max-time 120 \
    --config - -H 'Content-Type: application/json' \
    -d "{\"id\":\"$REQUEST_ID\",\"text\":\"\",\"sourceApp\":\"Public installation smoke test\",\"files\":[{\"path\":\"$INCOMING/HarnessShare-smoke.zip\",\"name\":\"HarnessShare-smoke.zip\",\"mimeType\":\"application/zip\"}]}" \
    "http://127.0.0.1:$PORT/v1/share")"
  /usr/bin/grep -q '"ok":true' <<<"$RESPONSE"
  /usr/bin/grep -q '"draft":"ready"' <<<"$RESPONSE"
  echo "UNSENT_DRAFT_SMOKE_PASS"
  echo "Confirm the attachment and Open/Finder actions in Harness, and that no Agent response was sent."
fi

echo "INSTALLATION_VERIFICATION_PASS"
