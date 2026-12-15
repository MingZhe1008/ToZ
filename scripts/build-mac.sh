#!/bin/bash
# Build on a native Mac of each architecture. No Apple credentials are required.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Darwin ]] || { echo 'Run on macOS with Xcode command line tools.' >&2; exit 1; }
version=$(node -p 'require("./package.json").version')
arch=$(node -p 'process.arch')
case "$arch" in
  arm64) cpu=arm64; folder=mac-arm64 ;;
  x64) cpu=x86_64; folder=mac ;;
  *) echo "Unsupported architecture: $arch" >&2; exit 1 ;;
esac
[[ "$(uname -m)" == "$cpu" ]]
out="dist/ToZ-$version-mac-$arch.dmg"
app="dist/$folder/ToZ.app"
work=.runtime/mac
mkdir -p "$work/icon.iconset" dist
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" build/icon.png --out "$work/icon.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size*2))" "$((size*2))" build/icon.png --out "$work/icon.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$work/icon.iconset" -o "$work/icon.icns"
npm run install:runtime
node_modules/.bin/electron-builder --mac dir "--$arch" --config electron-builder.mac.json
[[ "$(lipo -archs "$app/Contents/MacOS/ToZ")" == "$cpu" ]]
[[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")" == "$version" ]]
codesign --force --deep --sign - --timestamp=none "$app"
codesign --verify --deep --strict --verbose=2 "$app"
stage=$(mktemp -d "$work/image.XXXXXXXX")
ditto "$app" "$stage/ToZ.app"
ln -s /Applications "$stage/Applications"
hdiutil create -ov -format UDZO -fs HFS+ -volname ToZ -srcfolder "$stage" "$out"
hdiutil verify "$out"
shasum -a 256 "$out" > "$out.sha256"
cat "$out.sha256"
