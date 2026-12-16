#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mode="${1:-simulator}"
config="${CONFIGURATION:-Release}"
scheme=NextBlock
case "$mode" in
  simulator) sdk=iphonesimulator; platform="iOS Simulator"; signing=("CODE_SIGN_IDENTITY=-") ;;
  device) sdk=iphoneos; platform=iOS; signing=(CODE_SIGNING_ALLOWED=NO) ;;
  signed) sdk=iphoneos; platform=iOS; signing=("DEVELOPMENT_TEAM=${DEVELOPMENT_TEAM:?Select an Apple team for app groups}") ;;
  mac) sdk=macosx; scheme=NextBlockMac; platform=macOS; signing=(CODE_SIGNING_ALLOWED=NO) ;;
  *) echo 'Use simulator, device, signed, or mac' >&2; exit 2 ;;
esac
destination="generic/platform=$platform"
if [[ "$sdk" == iphoneos ]]; then
  if [[ -n "${NEXTBLOCK_ID:-}" ]]; then signing+=("NEXTBLOCK_ID=$NEXTBLOCK_ID"); fi
  if [[ -n "${NEXTBLOCK_GROUP:-}" ]]; then signing+=("NEXTBLOCK_GROUP=$NEXTBLOCK_GROUP"); fi
  if [[ "$mode" == signed && -n "${DEVICE_UDID:-}" ]]; then
    destination="platform=iOS,id=$DEVICE_UDID"
    signing+=(-allowProvisioningUpdates -allowProvisioningDeviceRegistration)
  fi
fi
mkdir -p Assets.xcassets/{AppIcon.appiconset,Campus.imageset}
cp ../../public/icons/campus.svg Assets.xcassets/Campus.imageset/
sips -z 1024 1024 ../WickCentral.App/Resources/AppIcon/icon.png --out Assets.xcassets/AppIcon.appiconset/icon.png >/dev/null
python3 - <<'PY'
import json, pathlib, subprocess
root = pathlib.Path('Assets.xcassets')
def write(path, images):
    (root / path / 'Contents.json').write_text(json.dumps(dict(images=images,info=dict(author='xcode',version=1))))
write('Campus.imageset', [dict(idiom='universal',filename='campus.svg')])
icons=[dict(idiom='universal',platform='ios',size='1024x1024',filename='icon.png')]
for size in [16,32,128,256,512]:
    for scale in [1,2]:
        name=f'icon-{size}-{scale}.png'
        dest=root/'AppIcon.appiconset'/name
        if not dest.exists() or dest.stat().st_mtime < pathlib.Path('../WickCentral.App/Resources/AppIcon/icon.png').stat().st_mtime:
            subprocess.run(['sips','-Z',str(size*scale),str(dest.parent/'icon.png'),'--out',str(dest)],check=True,stdout=subprocess.DEVNULL)
        icons.append(dict(idiom='mac',size=f'{size}x{size}',scale=f'{scale}x',filename=name))
write('AppIcon.appiconset', icons)
PY
"${XCODEGEN:-xcodegen}" generate
xcodebuild -quiet -scheme "$scheme" -configuration "$config" -sdk "$sdk" -destination "$destination" -derivedDataPath "build/$mode" "${signing[@]}" ARCHS=arm64 "MARKETING_VERSION=${VERSION:-2.0.2}" "CURRENT_PROJECT_VERSION=${BUILD:-27}" build
dir="$PWD/build/$mode/Build/Products/$config"
if [[ "$mode" != mac ]]; then dir="$dir-$sdk"; fi
app="$dir/Next Block.app"
test -d "$app"
if [[ "$mode" == mac ]]; then
  identity="${MAC_SIGN_IDENTITY:--}"
  entitlements=NextBlock.entitlements
  extension="$app/Contents/PlugIns/NextBlockWidgets.appex"
  signArgs=(--force --sign "$identity")
  if [[ "$identity" != "-" ]]; then
    signArgs+=(--options runtime --timestamp)
    group="${MAC_TEAM_ID:?Set MAC_TEAM_ID to the signing team}.gg.smke.wickcentral.beta"
    entitlements="build/mac/shared.entitlements"
    sed "s/group.gg.smke.wickcentral.beta/$group/" NextBlock.entitlements > "$entitlements"
    for bundle in "$app" "$extension"; do
      plutil -replace NextBlockGroup -string "$group" "$bundle/Contents/Info.plist"
    done
  fi
  codesign "${signArgs[@]}" --entitlements "$entitlements" "$extension"
  codesign "${signArgs[@]}" --entitlements "$entitlements" "$app"
  codesign --verify --deep --strict "$app"
fi
test -d "$app/PlugIns/NextBlockWidgets.appex" || test -d "$app/Contents/PlugIns/NextBlockWidgets.appex"
echo "$app"
