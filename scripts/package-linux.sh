#!/usr/bin/env bash
# Packages the Linux x64 release:
#   PCSX2-MCP-linux-x64/
#     PCSX2-MCP-x86_64.AppImage   PCSX2 with the DebugServer (Qt, KDDockWidgets, ... bundled)
#     run-pcsx2.sh                launcher
#     setup-mcp.sh                registers the MCP server with Claude Code / Gemini / ...
#     pcsx2-mcp-server/           MCP server (dist + production node_modules)
#     source/                     DebugServer sources + PCSX2 patch (GPL compliance)
#     tests/                      end-to-end smoke test
#
# Usage: scripts/package-linux.sh <pcsx2 source dir with build/> <deps prefix> [output dir]
# Run scripts/build-pcsx2-linux.sh first.
set -euo pipefail

SRC=$(realpath "${1:?usage: $0 <pcsx2 source dir> <deps prefix> [output dir]}")
DEPS=$(realpath "${2:?usage: $0 <pcsx2 source dir> <deps prefix> [output dir]}")
OUT=$(realpath -m "${3:-release}")
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
TOOLS=${TOOLS:-$HOME/.cache/pcsx2-mcp/tools}
NAME=PCSX2-MCP-linux-x64
STAGE="$OUT/$NAME"

mkdir -p "$TOOLS" "$OUT"
fetch() {
	[ -x "$TOOLS/$1" ] && return
	curl -fsSL -o "$TOOLS/$1" "$2"
	chmod +x "$TOOLS/$1"
}
fetch linuxdeploy-x86_64.AppImage https://github.com/linuxdeploy/linuxdeploy/releases/download/continuous/linuxdeploy-x86_64.AppImage
fetch linuxdeploy-plugin-qt-x86_64.AppImage https://github.com/linuxdeploy/linuxdeploy-plugin-qt/releases/download/continuous/linuxdeploy-plugin-qt-x86_64.AppImage
fetch appimagetool-x86_64.AppImage https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage
export APPIMAGE_EXTRACT_AND_RUN=1

echo "==> Building AppDir"
APPDIR="$OUT/PCSX2.AppDir"
rm -rf "$APPDIR"
cp "$SRC/.github/workflows/scripts/linux/pcsx2-qt.desktop" "$OUT/net.pcsx2.PCSX2.desktop"
cp "$SRC/bin/resources/icons/AppIconLarge.png" "$OUT/PCSX2.png"
(
	cd "$OUT"
	# Same Qt modules/plugins as PCSX2's own appimage-qt.sh.
	PATH="$DEPS/bin:$PATH" LD_LIBRARY_PATH="$DEPS/lib" \
	EXTRA_QT_MODULES="core;gui;svg;waylandclient;waylandcompositor;widgets;xcbqpa" \
	EXTRA_PLATFORM_PLUGINS="libqwayland.so" \
	DEPLOY_PLATFORM_THEMES="1" \
	QMAKE="$DEPS/bin/qmake6" \
	NO_STRIP="1" \
	"$TOOLS/linuxdeploy-x86_64.AppImage" --plugin qt --appdir="$APPDIR" \
		--executable="$SRC/build/bin/pcsx2-qt" \
		--library="$DEPS/lib/libshaderc_shared.so.1" \
		--desktop-file=net.pcsx2.PCSX2.desktop --icon-file=PCSX2.png
)
cp -a "$SRC/build/bin/resources" "$APPDIR/usr/bin"
rm -rf "$APPDIR/usr/bin/translations" "$APPDIR/usr/translations"
cp -a "$SRC/build/bin/translations" "$APPDIR/usr/bin"

echo "==> Building AppImage"
rm -rf "$STAGE"
mkdir -p "$STAGE"
ARCH=x86_64 "$TOOLS/appimagetool-x86_64.AppImage" "$APPDIR" "$STAGE/PCSX2-MCP-x86_64.AppImage"

echo "==> Staging MCP server"
mkdir -p "$STAGE/pcsx2-mcp-server"
(cd "$HERE/pcsx2-mcp-server" && npm ci --no-audit --no-fund && npm run build)
cp -a "$HERE/pcsx2-mcp-server/dist" "$HERE/pcsx2-mcp-server/package.json" "$HERE/pcsx2-mcp-server/package-lock.json" "$STAGE/pcsx2-mcp-server/"
(cd "$STAGE/pcsx2-mcp-server" && npm ci --omit=dev --no-audit --no-fund --ignore-scripts)

echo "==> Staging scripts, sources and docs"
cp "$HERE/run-pcsx2.sh" "$HERE/setup-mcp.sh" "$HERE/LICENSE" "$STAGE/"
cp "$HERE/README.md" "$STAGE/README.md"
mkdir -p "$STAGE/source" "$STAGE/tests"
cp "$HERE"/pcsx2-plugin/linux/DebugServer.{h,cpp} "$HERE/pcsx2-plugin/linux/pcsx2-debugserver.patch" "$STAGE/source/"
cp "$SRC/COPYING.GPLv3" "$STAGE/source/" 2> /dev/null || true
(cd "$SRC" && echo "PCSX2 source: $(git remote get-url origin 2> /dev/null || echo unknown) @ $(git rev-parse HEAD 2> /dev/null || echo unknown)") > "$STAGE/source/PCSX2-SOURCE.txt"
cp "$HERE"/tests/e2e/{run-e2e.sh,e2e.mjs,make_blank_gsdump.py} "$STAGE/tests/"
sed -i 's|ROOT=$(cd "$HERE/../.." \&\& pwd)|ROOT=$(cd "$HERE/.." \&\& pwd)|' "$STAGE/tests/run-e2e.sh"

echo "==> Creating tarball"
tar -C "$OUT" -cJf "$OUT/$NAME.tar.xz" "$NAME"
sha256sum "$OUT/$NAME.tar.xz" > "$OUT/$NAME.tar.xz.sha256"
ls -la "$OUT/$NAME.tar.xz"
echo "Done: $OUT/$NAME.tar.xz"
