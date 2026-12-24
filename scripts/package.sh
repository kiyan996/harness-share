#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/release"
VERSION="$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1], encoding="utf-8"))["version"])' "$ROOT/package.json")"
STAGE_ROOT="$DIST/package-staging"
PACKAGE="$STAGE_ROOT/package"
PUBLIC="$DIST/HarnessShare-release-macOS-$VERSION"
[[ "$STAGE_ROOT" == "$ROOT/release/package-staging" ]] || exit 2
[[ "$PUBLIC" == "$ROOT/release/HarnessShare-release-macOS-$VERSION" ]] || exit 2
rm -rf "$STAGE_ROOT" "$PUBLIC"
mkdir -p "$PACKAGE" "$PUBLIC"

clear_forbidden_xattrs() {
  local target="$1"
  xattr -cr "$target"
  /usr/bin/find "$target" \
    -exec xattr -d com.apple.FinderInfo {} \; \
    -exec xattr -d com.apple.ResourceFork {} \; \
    -exec xattr -d com.apple.fileprovider.fpfs#P {} \; 2>/dev/null || true
}

cp "$ROOT/package.json" "$ROOT/README.md" "$ROOT/PRIVACY.md" "$ROOT/LICENSE" \
  "$ROOT/index.js" "$ROOT/client.js" "$ROOT/icon.svg" "$ROOT/cordis.patch.yml" "$PACKAGE/"
cp -R "$ROOT/locale" "$ROOT/docs" "$ROOT/native" "$ROOT/scripts" "$ROOT/test" "$PACKAGE/"
# Keep internal release tooling and its self-referential artifact hashes out of the public package.
rm -f "$PACKAGE/scripts/package-real-machine-kit.sh"
clear_forbidden_xattrs "$PACKAGE"
/usr/bin/find "$PACKAGE" -name .DS_Store -delete
COPYFILE_DISABLE=1 tar --uid 0 --gid 0 --uname root --gname wheel \
  -czf "$DIST/dsh-harness-share-$VERSION.tgz" -C "$STAGE_ROOT" package

NATIVE_APP="$ROOT/dist/Harness Share.app"
if [[ ! -d "$NATIVE_APP" ]]; then
  echo "Missing $NATIVE_APP; run bash native/build.sh first." >&2
  exit 1
fi
clear_forbidden_xattrs "$NATIVE_APP"
COPYFILE_DISABLE=1 ditto -c -k --norsrc --keepParent \
  "$NATIVE_APP" "$DIST/HarnessShare-native-macOS-$VERSION.zip"

cp "$DIST/dsh-harness-share-$VERSION.tgz" "$DIST/HarnessShare-native-macOS-$VERSION.zip" \
  "$ROOT/README.md" "$ROOT/PRIVACY.md" "$ROOT/LICENSE" "$PUBLIC/"
mkdir -p "$PUBLIC/docs" "$PUBLIC/scripts"
cp "$ROOT/docs/VALIDATION.md" "$ROOT/docs/RELEASE.md" "$ROOT/docs/INSTALL-MACOS-ZH-CN.md" "$PUBLIC/docs/"
cp "$ROOT/scripts/verify-installation.sh" "$ROOT/scripts/audit-public.sh" \
  "$ROOT/scripts/verify-fresh-profiles.sh" "$ROOT/scripts/fresh-profile-check.mjs" "$PUBLIC/scripts/"
(
  cd "$DIST"
  shasum -a 256 "dsh-harness-share-$VERSION.tgz" "HarnessShare-native-macOS-$VERSION.zip" > "$PUBLIC/SHA256SUMS"
)
COPYFILE_DISABLE=1 ditto -c -k --norsrc --keepParent "$PUBLIC" "$DIST/HarnessShare-release-macOS-$VERSION.zip"

(
  cd "$DIST"
  shasum -a 256 "dsh-harness-share-$VERSION.tgz" "HarnessShare-native-macOS-$VERSION.zip" "HarnessShare-release-macOS-$VERSION.zip" > SHA256SUMS
)
rm -rf "$STAGE_ROOT" "$PUBLIC"
bash "$ROOT/scripts/audit-public.sh"
echo "Public packages written to $DIST"
