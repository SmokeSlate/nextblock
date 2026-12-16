#!/bin/zsh
set -euo pipefail

if [[ $# -ne 3 || ! "$1" =~ '^[0-9]+\.[0-9]+\.[0-9]+$' || ! "$2" =~ '^[0-9]+$' ]]; then
  echo 'Usage: build-unsigned-mac.sh VERSION BUILD OUTPUT_DIRECTORY' >&2
  exit 2
fi

version="$1"
build="$2"
output="$3"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
VERSION="$version" BUILD="$build" CONFIGURATION=Release bash "$repo/native/NextBlock/build.sh" mac
app="$repo/native/NextBlock/build/mac/Build/Products/Release/Next Block.app"
bundle_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")"
codesign --verify --deep --strict "$app"
mkdir -p "$output"
pkgbuild --component "$app" --install-location /Applications \
  --identifier "$bundle_id" --version "$version" \
  "$output/NextBlock-$version.pkg"
ditto -c -k --sequesterRsrc --keepParent "$app" "$output/NextBlock-$version.zip"
zsh "$repo/native/release/create-dmg.sh" "$app" "$version" "$output"
echo "Created Mac beta installers in $output"
