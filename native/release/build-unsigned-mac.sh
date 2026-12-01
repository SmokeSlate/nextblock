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
dotnet="${DOTNET:-$HOME/.dotnet/dotnet}"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

"$dotnet" build "$repo/native/WickCentral.App/WickCentral.App.csproj" \
  -c Release \
  -p:TargetFrameworksOverride=net10.0-maccatalyst \
  -p:RuntimeIdentifier=maccatalyst-arm64 \
  -p:ValidateXcodeVersion=false \
  -p:WickCentralUnsignedMac=true \
  "-p:ApplicationDisplayVersion=$version" \
  "-p:ApplicationVersion=$build"

app="$repo/native/WickCentral.App/bin/Release/net10.0-maccatalyst/maccatalyst-arm64/WickCentral.app"
"$repo/native/release/apply-mac-icon.sh" "$app" "$repo/native/WickCentral.App/Resources/AppIcon/icon.png"
codesign --verify --deep --strict "$app"
signature="$(codesign -dv --verbose=4 "$app" 2>&1)"
if [[ "$signature" != *"Signature=adhoc"* ]]; then
  echo 'Expected an ad hoc signed app. Refusing to package a different signing identity.' >&2
  exit 1
fi

mkdir -p "$output"
pkgbuild --component "$app" --install-location /Applications \
  --identifier gg.smke.wickcentral --version "$version" \
  "$output/WickCentral-$version.pkg"
ditto -c -k --sequesterRsrc --keepParent "$app" "$output/WickCentral-$version.zip"
"$repo/native/release/create-dmg.sh" "$app" "$version" "$output"
echo "Created unsigned Mac installers in $output"
