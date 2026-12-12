#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VERSION="${1:-1.0.13}"
BUILD="${2:-14}"
SDK="${3:-iphoneos}"
OUT_DIR="$SCRIPT_DIR/build"
SYMROOT="$OUT_DIR/sym"
OBJROOT="$OUT_DIR/obj"

export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

xcodebuild \
  -project "$SCRIPT_DIR/WickCentralWidget.xcodeproj" \
  -target WickCentralWidget \
  -configuration Release \
  -sdk "$SDK" \
  SYMROOT="$SYMROOT" \
  OBJROOT="$OBJROOT" \
  MARKETING_VERSION="$VERSION" \
  CURRENT_PROJECT_VERSION="$BUILD" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  build

PRODUCTS_DIR="$SYMROOT/Release-$SDK"
cp "$PRODUCTS_DIR/libWickCentralActivityBridge.a" "$OUT_DIR/libWickCentralActivityBridge.a"
rm -rf "$OUT_DIR/WickCentralWidget.appex"
ditto "$PRODUCTS_DIR/WickCentralWidget.appex" "$OUT_DIR/WickCentralWidget.appex"

# Ensure no stale signature or provisioning profile remains for downstream JAS signing.
rm -rf "$OUT_DIR/WickCentralWidget.appex/_CodeSignature" "$OUT_DIR/WickCentralWidget.appex/embedded.mobileprovision"

echo "Built bridge: $OUT_DIR/libWickCentralActivityBridge.a"
echo "Built widget: $OUT_DIR/WickCentralWidget.appex"
