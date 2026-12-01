#!/bin/zsh
set -euo pipefail

if [[ $# -ne 3 || ! "$2" =~ '^[0-9]+\.[0-9]+\.[0-9]+$' || ! -d "$1" ]]; then
  echo 'Usage: create-dmg.sh APP_PATH VERSION OUTPUT_DIRECTORY' >&2
  exit 2
fi

app="$1"
version="$2"
output="$3"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
dmgbuild="${WICKCENTRAL_DMGBUILD:-$HOME/.wickcentral-dmg-tools/bin/dmgbuild}"
if [[ ! -x "$dmgbuild" ]]; then
  echo "Install dmgbuild 1.5.2 in $HOME/.wickcentral-dmg-tools before making a DMG." >&2
  exit 1
fi
mkdir -p "$output"
"$dmgbuild" -s "$repo/native/release/dmg-settings.py" \
  -D "app=$app" \
  -D "background=$repo/native/release/dmg-background.png" \
  "WickCentral $version" "$output/WickCentral-$version.dmg"
hdiutil verify "$output/WickCentral-$version.dmg" -quiet
echo "Created $output/WickCentral-$version.dmg"
