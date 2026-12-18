#!/bin/sh
set -eu
# The linker uses the output basename in the arm64 ad-hoc signature.
# Keep the default content-derived UUID: modern dyld requires LC_UUID.
root=$(cd "$(dirname "$0")/.." && pwd)
cc=${CC:-$(/usr/bin/xcrun --find clang)}
sdk=${SDKROOT:-$(/usr/bin/xcrun --show-sdk-path)}
lipo=${LIPO:-$(/usr/bin/xcrun --find lipo)}
stage=$(mktemp -d "${TMPDIR:-/tmp}/workspace-stat.XXXXXX")
trap 'rm -rf "$stage"' EXIT
for arch in x86_64 arm64; do
  mkdir "$stage/$arch"
  "$cc" -arch "$arch" -isysroot "$sdk" -mmacosx-version-min=11.0 \
    -O2 -Wall -Wextra -Werror -Wno-deprecated-declarations -Wl,-S,-x \
    "$root/src/native/workspace-stat-darwin.c" -o "$stage/$arch/workspace-stat-darwin"
done
"$lipo" -create "$stage/x86_64/workspace-stat-darwin" "$stage/arm64/workspace-stat-darwin" \
  -output "$root/lib/workspace-stat-darwin"
