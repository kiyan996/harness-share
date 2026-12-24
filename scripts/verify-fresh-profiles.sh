#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_ROOT="${DSH_APP_ROOT:-/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh}"
RUNTIME_NODE="${DSH_RUNTIME_NODE:-/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness}"
if [[ ! -x "$RUNTIME_NODE" ]]; then
  echo "DSH runtime Node was not found. Set DSH_RUNTIME_NODE to the Node executable shipped with DSH." >&2
  exit 2
fi
export ELECTRON_RUN_AS_NODE=1
export DSH_DESKTOP_NODE_EXECUTABLE="${DSH_DESKTOP_NODE_EXECUTABLE:-/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness}"
if [[ -z "${HARNESS_SHARE_BUNDLE:-}" ]]; then
  VERSION=""
  if [[ -f "$ROOT/package.json" ]]; then
    VERSION="$(plutil -extract version raw "$ROOT/package.json" 2>/dev/null || true)"
    if [[ -z "$VERSION" ]]; then
      VERSION="$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT/package.json" | head -n 1)"
    fi
  fi
  if [[ -n "$VERSION" ]]; then
    for CANDIDATE in "$ROOT/dsh-harness-share-$VERSION.tgz" "$ROOT/release/dsh-harness-share-$VERSION.tgz" "$ROOT/dist/dsh-harness-share-$VERSION.tgz"; do
      if [[ -f "$CANDIDATE" ]]; then
        HARNESS_SHARE_BUNDLE="$CANDIDATE"
        break
      fi
    done
  else
    shopt -s nullglob
    CANDIDATES=("$ROOT"/dsh-harness-share-*.tgz "$ROOT"/release/dsh-harness-share-*.tgz "$ROOT"/dist/dsh-harness-share-*.tgz)
    shopt -u nullglob
    if [[ "${#CANDIDATES[@]}" -eq 1 ]]; then
      HARNESS_SHARE_BUNDLE="${CANDIDATES[0]}"
    elif [[ "${#CANDIDATES[@]}" -gt 1 ]]; then
      echo "Multiple Harness Share bundles found. Set HARNESS_SHARE_BUNDLE to the exact .tgz." >&2
      exit 2
    fi
  fi
fi
export HARNESS_SHARE_BUNDLE
if [[ ! -f "${HARNESS_SHARE_BUNDLE:-}" ]]; then
  echo "A dsh-harness-share .tgz was not found beside this script or in release/ or dist/." >&2
  exit 2
fi
exec "$RUNTIME_NODE" "$ROOT/scripts/fresh-profile-check.mjs" --app-root "$APP_ROOT" --bundle "$HARNESS_SHARE_BUNDLE" --rounds 2
