#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/release"
VERSION="$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1], encoding="utf-8"))["version"])' "$ROOT/package.json")"
TGZ="$DIST/dsh-harness-share-$VERSION.tgz"
NATIVE_ZIP="$DIST/HarnessShare-native-macOS-$VERSION.zip"
REPORT="$DIST/PUBLIC-AUDIT.txt"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/harness-share-audit.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
[[ -f "$TGZ" && -f "$NATIVE_ZIP" ]] || { echo "Release archives are missing." >&2; exit 1; }

tar -tzf "$TGZ" > "$WORK/bundle-files.txt"
unzip -Z1 "$NATIVE_ZIP" > "$WORK/native-files.txt"
if /usr/bin/grep -E '(^|/)(node_modules|\.private|dist|CaptureHarnessWindows|\.DS_Store|\.AppleDouble)(/|$)|(^|/)\._[^/]+$|harness-window-|\.(png|jpe?g|webp)$' "$WORK/bundle-files.txt" "$WORK/native-files.txt" > "$WORK/forbidden-files.txt"; then
  echo "Privacy audit failed: local metadata, debug, or image artifacts found in an archive." >&2
  exit 1
fi

mkdir -p "$WORK/bundle" "$WORK/native"
tar -xzf "$TGZ" -C "$WORK/bundle"
unzip -q "$NATIVE_ZIP" -d "$WORK/native"
BUILD_USER="$(id -un)"
HOME_PREFIX="/$(printf 'Users')/"
{
  printf '%s\n' "$HOME_PREFIX"
  printf '%s\n' "$HOME"
  printf '%s\n' "$BUILD_USER"
} > "$WORK/private-patterns.txt"
if /usr/bin/grep -R -I -l -F -f "$WORK/private-patterns.txt" "$WORK/bundle" "$WORK/native" > "$WORK/text-leaks.txt"; then
  echo "Privacy audit failed: build identity or absolute home path found in release text." >&2
  exit 1
fi
if /usr/bin/grep -R -I -l -E 'Bearer[[:space:]]+[0-9a-fA-F]{48,}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}' "$WORK/bundle" "$WORK/native" > "$WORK/secret-leaks.txt"; then
  echo "Privacy audit failed: token-like or concrete session UUID content found." >&2
  exit 1
fi

APP="$WORK/native/Harness Share.app"
for PLIST in "$APP/Contents/Info.plist" "$APP/Contents/PlugIns/HarnessShareExtension.appex/Contents/Info.plist"; do
  [[ "$(plutil -extract CFBundleShortVersionString raw "$PLIST")" == "$VERSION" ]] || {
    echo "Privacy audit failed: native and DSH package versions do not match." >&2
    exit 1
  }
done
for BINARY in "$APP/Contents/MacOS/HarnessShare" "$APP/Contents/PlugIns/HarnessShareExtension.appex/Contents/MacOS/HarnessShareExtension"; do
  strings -a "$BINARY" > "$WORK/binary-strings.txt"
  if /usr/bin/grep -F -f "$WORK/private-patterns.txt" "$WORK/binary-strings.txt" > "$WORK/binary-leaks.txt"; then
    echo "Privacy audit failed: build identity or source path embedded in a native binary." >&2
    exit 1
  fi
  lipo -info "$BINARY" | /usr/bin/grep -q 'arm64'
  lipo -info "$BINARY" | /usr/bin/grep -q 'x86_64'
done

codesign --verify --deep --strict "$APP"
SANDBOX="$(codesign -d --entitlements :- "$APP/Contents/PlugIns/HarnessShareExtension.appex" 2>/dev/null | plutil -extract 'com\.apple\.security\.app-sandbox' raw -)"
[[ "$SANDBOX" == "true" ]]
BUNDLE_FILES="$(wc -l < "$WORK/bundle-files.txt" | tr -d ' ')"
NATIVE_FILES="$(wc -l < "$WORK/native-files.txt" | tr -d ' ')"
{
  echo "Harness Share public privacy audit"
  echo "Version: $VERSION"
  echo "Result: PASS"
  echo "Bundle entries: $BUNDLE_FILES"
  echo "Native entries: $NATIVE_FILES"
  echo "No build-user home path, username, raw bearer token, concrete session UUID, screenshots, local captures, macOS metadata, node_modules, or private debug directory detected."
  echo "Native architectures: arm64 + x86_64"
  echo "Signature and App Sandbox entitlement: valid"
  echo "This audit does not replace manual source review or testing on other computers."
} > "$REPORT"
echo "PUBLIC_PRIVACY_AUDIT_PASS"
echo "Report: $REPORT"
