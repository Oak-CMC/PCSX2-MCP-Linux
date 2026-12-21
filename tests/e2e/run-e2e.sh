#!/usr/bin/env bash
# End-to-end smoke test on a real PCSX2 Linux build:
#   1. boots pcsx2-qt (with the DebugServer patch) on a blank, BIOS-free GS dump
#      under Xvfb, with Pine enabled,
#   2. drives it through the Linux MCP server over stdio (e2e.mjs).
#
# Usage: tests/e2e/run-e2e.sh <path to pcsx2-qt or PCSX2 AppRun/AppImage>
# Needs: xvfb-run, python3, node >= 18, and `npm ci && npm run build` done in pcsx2-mcp-server.
set -euo pipefail

PCSX2_BIN=${1:?usage: $0 <pcsx2-qt | AppRun | AppImage>}
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
WORK=$(mktemp -d)
cleanup() {
	# xvfb-run runs in its own process group (setsid): stop PCSX2 and Xvfb with it.
	if [ -n "${PCSX2_PID:-}" ]; then
		kill -TERM -- "-$PCSX2_PID" 2>/dev/null || true
		for _ in $(seq 1 20); do kill -0 -- "-$PCSX2_PID" 2>/dev/null || break; sleep 0.25; done
		kill -KILL -- "-$PCSX2_PID" 2>/dev/null || true
	fi
	rm -rf "$WORK"
}
trap cleanup EXIT

PORT=${PCSX2_DEBUG_SERVER_PORT:-21512}
python3 "$HERE/make_blank_gsdump.py" "$WORK/blank.gs"

mkdir -p "$WORK/config/PCSX2/inis" "$WORK/run"
chmod 700 "$WORK/run"
cat > "$WORK/config/PCSX2/inis/PCSX2.ini" <<INI
[UI]
SettingsVersion = 1
SetupWizardIncomplete = false
ConfirmShutdown = false
[EmuCore]
EnablePINE = true
PINESlot = 28011
[EmuCore/GS]
Renderer = 11
INI

export HOME="$WORK" XDG_CONFIG_HOME="$WORK/config" XDG_RUNTIME_DIR="$WORK/run"
export PCSX2_DEBUG_SERVER_PORT="$PORT" APPIMAGE_EXTRACT_AND_RUN=1 QT_QPA_PLATFORM=xcb

if (echo > "/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
	echo "Port $PORT is already in use; stop the other PCSX2 or set PCSX2_DEBUG_SERVER_PORT." >&2
	exit 1
fi
setsid xvfb-run -a "$PCSX2_BIN" -earlyconsolelog -nogui "$WORK/blank.gs" > "$WORK/pcsx2.log" 2>&1 &
PCSX2_PID=$!

for _ in $(seq 1 90); do
	if grep -q "\[DebugServer\] Listening" "$WORK/pcsx2.log" 2>/dev/null; then break; fi
	sleep 1
done
grep -q "\[DebugServer\] Listening" "$WORK/pcsx2.log" || { echo "DebugServer did not start:"; cat "$WORK/pcsx2.log"; exit 1; }

node "$HERE/e2e.mjs" "$ROOT/pcsx2-mcp-server/dist/index.js" "$PORT"
