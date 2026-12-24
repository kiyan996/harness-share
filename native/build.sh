#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist"
APP="$DIST/Harness Share.app"
EXT="$APP/Contents/PlugIns/HarnessShareExtension.appex"
BUILD="$DIST/.native-build"
INSTALL=0
for arg in "$@"; do
  case "$arg" in
    --install) INSTALL=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

clear_forbidden_xattrs() {
  local target="$1"
  xattr -cr "$target"
  # On current macOS, xattr -cr can leave FinderInfo and file-provider
  # metadata behind. codesign rejects those attributes on a bundle.
  /usr/bin/find "$target" \
    -exec xattr -d com.apple.FinderInfo {} \; \
    -exec xattr -d com.apple.ResourceFork {} \; \
    -exec xattr -d com.apple.fileprovider.fpfs#P {} \; 2>/dev/null || true
}

[[ "$(uname -s)" == "Darwin" ]] || { echo "Harness Share currently builds only on macOS." >&2; exit 1; }
[[ "$APP" == "$ROOT/dist/Harness Share.app" ]] || { echo "Unexpected build path: $APP" >&2; exit 2; }
[[ "$BUILD" == "$ROOT/dist/.native-build" ]] || { echo "Unexpected intermediate path: $BUILD" >&2; exit 2; }
VERSION="$(plutil -extract version raw "$ROOT/package.json")"
for PLIST in "$ROOT/native/App-Info.plist" "$ROOT/native/Extension-Info.plist"; do
  [[ "$(plutil -extract CFBundleShortVersionString raw "$PLIST")" == "$VERSION" ]] || {
    echo "Native plist version does not match package.json ($VERSION)." >&2
    exit 2
  }
done

# Always rebuild from source; never reuse signatures or Finder metadata.
rm -rf "$APP" "$BUILD"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$EXT/Contents/MacOS" "$EXT/Contents/Resources" "$BUILD"

for ARCH in arm64 x86_64; do
  swiftc -O -swift-version 5 -runtime-compatibility-version none -file-prefix-map "$ROOT"=. -target "$ARCH-apple-macosx12.0" \
    "$ROOT/native/main.swift" "$ROOT/native/Shared.swift" \
    -framework AppKit -framework Foundation \
    -module-name HarnessShareApp -o "$BUILD/HarnessShare-$ARCH"
  swiftc -O -swift-version 5 -parse-as-library -runtime-compatibility-version none -file-prefix-map "$ROOT"=. -target "$ARCH-apple-macosx12.0" \
    "$ROOT/native/ShareViewController.swift" "$ROOT/native/Shared.swift" "$ROOT/native/ZipWriter.swift" \
    -framework AppKit -framework Foundation -framework UniformTypeIdentifiers \
    -Xlinker -e -Xlinker _NSExtensionMain \
    -module-name HarnessShareExtension -o "$BUILD/HarnessShareExtension-$ARCH"
done
lipo -create "$BUILD/HarnessShare-arm64" "$BUILD/HarnessShare-x86_64" -output "$APP/Contents/MacOS/HarnessShare"
lipo -create "$BUILD/HarnessShareExtension-arm64" "$BUILD/HarnessShareExtension-x86_64" -output "$EXT/Contents/MacOS/HarnessShareExtension"
ARCHES="$(lipo -info "$APP/Contents/MacOS/HarnessShare")"
[[ "$ARCHES" == *arm64* && "$ARCHES" == *x86_64* ]] || { echo "Universal app build failed: $ARCHES" >&2; exit 1; }
EXT_ARCHES="$(lipo -info "$EXT/Contents/MacOS/HarnessShareExtension")"
[[ "$EXT_ARCHES" == *arm64* && "$EXT_ARCHES" == *x86_64* ]] || { echo "Universal extension build failed: $EXT_ARCHES" >&2; exit 1; }

cp "$ROOT/native/App-Info.plist" "$APP/Contents/Info.plist"
cp "$ROOT/native/Extension-Info.plist" "$EXT/Contents/Info.plist"
cp "$ROOT/native/HarnessShare.icns" "$APP/Contents/Resources/HarnessShare.icns"
cp "$ROOT/native/HarnessShare.icns" "$EXT/Contents/Resources/HarnessShare.icns"
plutil -lint "$APP/Contents/Info.plist" "$EXT/Contents/Info.plist"
# Finder and File Provider can attach metadata to bundles on the Desktop while
# codesign is running. Move the completed bundle to an owned temporary directory
# before signing; package.sh later verifies the exact ZIP after extraction.
SIGN_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/harness-share-sign.XXXXXX")"
trap 'rm -rf "$SIGN_ROOT"' EXIT
[[ "$SIGN_ROOT" == "${TMPDIR:-/tmp}"/harness-share-sign.* ]] || { echo "Unexpected signing path: $SIGN_ROOT" >&2; exit 2; }
DIST_APP="$APP"
SIGNED_APP="$SIGN_ROOT/Harness Share.app"
[[ "$DIST_APP" == "$ROOT/dist/Harness Share.app" && "$SIGNED_APP" == "$SIGN_ROOT/Harness Share.app" ]] || {
  echo "Unexpected app signing source or destination." >&2
  exit 2
}
mv "$DIST_APP" "$SIGNED_APP"
APP="$SIGNED_APP"
EXT="$APP/Contents/PlugIns/HarnessShareExtension.appex"
clear_forbidden_xattrs "$APP"
codesign --force --sign - --entitlements "$ROOT/native/ShareExtension.entitlements" "$EXT"
clear_forbidden_xattrs "$APP"
codesign --force --sign - "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"
SANDBOX="$(codesign -d --entitlements :- "$EXT" 2>/dev/null | plutil -extract 'com\.apple\.security\.app-sandbox' raw -)"
[[ "$SANDBOX" == "true" ]] || { echo "Share extension is missing App Sandbox entitlement" >&2; exit 1; }

# Keep a distributable copy beside the bundle archives. Do not treat this
# Desktop copy as signature evidence; the exact native ZIP is verified later.
ditto "$APP" "$DIST_APP"
clear_forbidden_xattrs "$DIST_APP"

if [[ "$INSTALL" == 1 ]]; then
  INSTALL_ROOT="/Applications"
  TARGET="$INSTALL_ROOT/Harness Share.app"
  BACKUP_ROOT="$HOME/Library/Backups/Harness Share"
  mkdir -p "$INSTALL_ROOT" "$BACKUP_ROOT"
  if [[ -e "$TARGET" ]]; then
    BACKUP="$BACKUP_ROOT/Harness Share-$(date +%Y%m%d-%H%M%S).app"
    mv "$TARGET" "$BACKUP"
    echo "Previous app moved to: $BACKUP"
  fi
  LEGACY_TARGET="$HOME/Applications/Harness Share.app"
  if [[ -e "$LEGACY_TARGET" ]]; then
    LEGACY_BACKUP="$BACKUP_ROOT/Harness Share-legacy-$(date +%Y%m%d-%H%M%S).app"
    mv "$LEGACY_TARGET" "$LEGACY_BACKUP"
    echo "Legacy user-local app moved to: $LEGACY_BACKUP"
  fi
  ditto "$APP" "$TARGET"
  clear_forbidden_xattrs "$TARGET"
  codesign --verify --deep --strict "$TARGET"
  LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
  "$LSREGISTER" -f "$TARGET"
  pluginkit -a "$TARGET/Contents/PlugIns/HarnessShareExtension.appex"
  pluginkit -e use -p com.apple.share-services -i dev.harness-share.macos.share-extension
  open "$TARGET"
  sleep 2
  INSTALLED_SANDBOX="$(codesign -d --entitlements :- "$TARGET/Contents/PlugIns/HarnessShareExtension.appex" 2>/dev/null | plutil -extract 'com\.apple\.security\.app-sandbox' raw -)"
  [[ "$INSTALLED_SANDBOX" == "true" ]] || { echo "Installed extension lost App Sandbox entitlement" >&2; exit 1; }
  REGISTRATION="$(pluginkit -m -i dev.harness-share.macos.share-extension || true)"
  [[ "$REGISTRATION" == *"dev.harness-share.macos.share-extension"* ]] || { echo "Share extension did not register with PlugInKit" >&2; exit 1; }
  echo "Installed and registered: $TARGET"
else
  echo "Built universal app: $DIST_APP"
fi
rm -rf "$BUILD"
