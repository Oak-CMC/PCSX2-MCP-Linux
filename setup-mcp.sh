#!/usr/bin/env bash
# PCSX2-MCP setup for Linux.
#
# Checks Node.js, installs the MCP server's dependencies if needed, and
# registers the "pcsx2" MCP server with the AI clients it finds:
#   - Claude Code        (claude mcp add, user scope)
#   - Gemini CLI         (~/.gemini/settings.json)
#   - Antigravity        (~/.gemini/antigravity/mcp_config.json)
#   - Claude Desktop     (~/.config/Claude/claude_desktop_config.json, if present)
# and prints a VS Code snippet. Existing settings files are backed up and merged,
# never overwritten.
#
# Usage: ./setup-mcp.sh [--dry-run]
set -euo pipefail

DRY_RUN=0
[ "${1:-}" = "--dry-run" ] && DRY_RUN=1

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SERVER_DIR="$HERE/pcsx2-mcp-server"
ENTRY="$SERVER_DIR/dist/index.js"

say() { printf '%s\n' "$*"; }

# ---- Node.js ----------------------------------------------------------------
if ! command -v node > /dev/null 2>&1; then
	say "✗ Node.js was not found. Install Node.js 18 or newer (e.g. 'sudo apt install nodejs', 'sudo dnf install nodejs', or https://nodejs.org) and run this again."
	exit 1
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 18 ]; then
	say "✗ Node.js $(node --version) is too old; version 18 or newer is required."
	exit 1
fi
NODE_BIN=$(command -v node)
say "✓ Node.js $(node --version) at $NODE_BIN"

# ---- MCP server build -------------------------------------------------------
if [ ! -f "$ENTRY" ] || [ ! -d "$SERVER_DIR/node_modules/@modelcontextprotocol" ]; then
	say "• Installing MCP server dependencies (npm ci) and building..."
	if [ "$DRY_RUN" = 0 ]; then
		(cd "$SERVER_DIR" && npm ci --no-audit --no-fund && npm run build)
	fi
fi
say "✓ MCP server: $ENTRY"

# ---- JSON config merge helper ----------------------------------------------
merge_json() {
	# merge_json <file> <top-level key> : adds/updates <key>.pcsx2 = {command,args}
	local file="$1" key="$2"
	if [ "$DRY_RUN" = 1 ]; then
		say "  (dry run) would add \"pcsx2\" under \"$key\" in $file"
		return
	fi
	mkdir -p "$(dirname "$file")"
	[ -f "$file" ] && cp "$file" "$file.bak.$(date +%Y%m%d%H%M%S)"
	node - "$file" "$key" "$NODE_BIN" "$ENTRY" <<'JS'
const fs = require('fs');
const [file, key, command, entry] = process.argv.slice(2);
let cfg = {};
if (fs.existsSync(file)) {
  const raw = fs.readFileSync(file, 'utf8').trim();
  if (raw) cfg = JSON.parse(raw);
}
cfg[key] = cfg[key] || {};
cfg[key].pcsx2 = { command, args: [entry] };
fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
JS
	say "  ✓ updated $file"
}

# ---- Clients ----------------------------------------------------------------
if command -v claude > /dev/null 2>&1; then
	say "• Claude Code found"
	if [ "$DRY_RUN" = 1 ]; then
		say "  (dry run) would run: claude mcp add --scope user pcsx2 -- $NODE_BIN $ENTRY"
	else
		claude mcp remove --scope user pcsx2 > /dev/null 2>&1 || true
		claude mcp add --scope user pcsx2 -- "$NODE_BIN" "$ENTRY" && say "  ✓ registered with 'claude mcp add'"
	fi
else
	say "• Claude Code not found. To add it later: claude mcp add --scope user pcsx2 -- $NODE_BIN $ENTRY"
fi

if [ -d "$HOME/.gemini" ] || command -v gemini > /dev/null 2>&1; then
	say "• Gemini CLI"
	merge_json "$HOME/.gemini/settings.json" mcpServers
fi
if [ -d "$HOME/.gemini/antigravity" ]; then
	say "• Antigravity"
	merge_json "$HOME/.gemini/antigravity/mcp_config.json" mcpServers
fi
if [ -d "$HOME/.config/Claude" ]; then
	say "• Claude Desktop"
	merge_json "$HOME/.config/Claude/claude_desktop_config.json" mcpServers
fi

cat <<MSG

VS Code (.vscode/mcp.json in your project):
{
  "servers": {
    "pcsx2": { "command": "$NODE_BIN", "args": ["$ENTRY"] }
  }
}

Next steps:
  1. Start PCSX2 with ./run-pcsx2.sh (or your own build with the DebugServer patch).
  2. For Pine (game info, save states): Settings > Advanced > Enable PINE.
  3. Boot a game, restart your AI client and ask: "Connect to PCSX2 and show me the thread list".
MSG
