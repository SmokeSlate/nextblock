#!/bin/zsh
set -euo pipefail

if [[ $# -ne 2 || ! -d "$1" || ! -f "$2" ]]; then
  echo 'Usage: apply-mac-icon.sh APP_PATH ICON_PNG' >&2
  exit 2
fi

app="$1"
source="$2"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
iconset="$work/WickCentral.iconset"
mkdir -p "$iconset"

for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$source" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" "$source" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$app/Contents/Resources/WickCentral.icns"

plist="$app/Contents/Info.plist"
if /usr/libexec/PlistBuddy -c 'Print :CFBundleIconFile' "$plist" >/dev/null 2>&1; then
  /usr/libexec/PlistBuddy -c 'Set :CFBundleIconFile WickCentral.icns' "$plist"
else
  /usr/libexec/PlistBuddy -c 'Add :CFBundleIconFile string WickCentral.icns' "$plist"
fi

codesign -d --entitlements :- "$app" >"$work/entitlements.plist" 2>/dev/null
codesign --force --deep --sign - --entitlements "$work/entitlements.plist" "$app"
codesign --verify --deep --strict "$app"
