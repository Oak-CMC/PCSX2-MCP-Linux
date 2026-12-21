#!/usr/bin/env bash
# Starts the bundled PCSX2 (with the MCP DebugServer on 127.0.0.1:21512).
# Any arguments are passed to PCSX2, e.g.: ./run-pcsx2.sh -fastboot ~/games/game.iso
#
# Environment:
#   PCSX2_DEBUG_SERVER_PORT=<port>  use another port for the DebugServer
#   PCSX2_DEBUG_SERVER=0            disable the DebugServer
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
APPIMAGE=$(ls "$HERE"/PCSX2-MCP-*.AppImage 2> /dev/null | head -n1)
if [ -z "$APPIMAGE" ]; then
	echo "PCSX2 AppImage not found next to $0" >&2
	exit 1
fi
# Without FUSE the AppImage can still run by extracting itself to a temp dir.
if [ ! -e /dev/fuse ] || ! command -v fusermount > /dev/null 2>&1 && ! command -v fusermount3 > /dev/null 2>&1; then
	export APPIMAGE_EXTRACT_AND_RUN=1
fi
exec "$APPIMAGE" "$@"
