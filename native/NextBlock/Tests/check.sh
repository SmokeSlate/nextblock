#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
xcrun swiftc -parse-as-library -D DEBUG -enable-testing -module-name NextBlock \
  -emit-library -emit-module -emit-module-path "$build/NextBlock.swiftmodule" \
  -o "$build/libNextBlock.dylib" App/*.swift Shared/*.swift
xcrun swiftc -parse-as-library -I "$build" -L "$build" -lNextBlock \
  Tests/AppChecks.swift -o "$build/AppChecks"
"$build/AppChecks"
