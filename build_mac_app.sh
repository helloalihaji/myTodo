#!/bin/zsh
set -euo pipefail

PROJECT_DIR="${0:A:h}"
APP_BUNDLE="$PROJECT_DIR/myTodo.app"
CONTENTS_DIR="$APP_BUNDLE/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
WEB_DIR="$RESOURCES_DIR/web"
WORK_DIR="$PROJECT_DIR/.mac-build"
ICONSET_DIR="$WORK_DIR/AppIcon.iconset"
MASTER_ICON="$WORK_DIR/AppIcon-1024.png"

cd "$PROJECT_DIR"
npm install --no-audit --no-fund
npm run build

killall myTodoQuickNote 2>/dev/null || true
killall myTodo 2>/dev/null || true
sleep 0.15

rm -rf "$APP_BUNDLE" "$WORK_DIR"
mkdir -p "$MACOS_DIR" "$WEB_DIR" "$ICONSET_DIR"

cp -R "$PROJECT_DIR/dist/"* "$WEB_DIR/"
cp "$PROJECT_DIR/mac/Info.plist" "$CONTENTS_DIR/Info.plist"

export CLANG_MODULE_CACHE_PATH="$WORK_DIR/clang-module-cache"
swiftc -O \
    -target arm64-apple-macosx14.0 \
    -framework AppKit \
    -framework WebKit \
    "$PROJECT_DIR/mac/main.swift" \
    -o "$MACOS_DIR/myTodo"

swiftc -O \
    -target arm64-apple-macosx14.0 \
    -framework AppKit \
    -framework Carbon \
    "$PROJECT_DIR/mac/quicknote.swift" \
    -o "$MACOS_DIR/myTodoQuickNote"

swift "$PROJECT_DIR/mac/make_icon.swift" "$MASTER_ICON"
for size in 16 32 128 256 512; do
    sips -z "$size" "$size" "$MASTER_ICON" --out "$ICONSET_DIR/icon_${size}x${size}.png" >/dev/null
    double_size=$((size * 2))
    sips -z "$double_size" "$double_size" "$MASTER_ICON" --out "$ICONSET_DIR/icon_${size}x${size}@2x.png" >/dev/null
done
swift "$PROJECT_DIR/mac/make_icns.swift" "$ICONSET_DIR" "$RESOURCES_DIR/AppIcon.icns"

rm -rf "$WORK_DIR"
codesign --force --deep --sign - "$APP_BUNDLE"

echo "Built macOS app at: $APP_BUNDLE"
