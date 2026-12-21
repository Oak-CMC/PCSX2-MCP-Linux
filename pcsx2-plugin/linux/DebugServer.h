// SPDX-FileCopyrightText: 2026 PS2Recomp Debug Bridge, Linux port
// SPDX-License-Identifier: MIT
//
// PCSX2 Debug Server - JSON/TCP API wrapping DebugInterface.
// Linux port of the DebugServer from PCSX2-MCP (hkmodd). The wire protocol and
// the JSON responses are kept byte-for-byte identical to the original so the
// existing MCP server (pcsx2-mcp-server) works unchanged against it.
//
// Protocol: newline-delimited JSON over TCP, 127.0.0.1:21512 by default.
//   Request:  {"cmd":"read_registers","cpu":"ee","category":0}\n
//   Response: {"ok":true,"data":{...}}\n
//
// The port can be overridden with the PCSX2_DEBUG_SERVER_PORT environment variable.

#pragma once

#include <string>

namespace DebugServer
{
	static constexpr int DEFAULT_PORT = 21512;

	// Start the debug server on the given TCP port (bound to 127.0.0.1 only).
	// Called from VMManager::Initialize() once a VM has booted.
	void Start(int port = DEFAULT_PORT);

	// Stop the server, close all client connections and join the server thread.
	// Called from VMManager::Shutdown().
	void Stop();

	// Check if server is running
	bool IsRunning();

	// Called when a breakpoint is hit. Reserved for future push notifications.
	void OnBreakpointHit();

	// Process one request line and return the JSON response (without trailing newline).
	// Exposed so the protocol can be unit tested without opening a socket.
	std::string HandleCommand(const std::string& jsonLine);

	// Returns the port requested by PCSX2_DEBUG_SERVER_PORT, or DEFAULT_PORT.
	int GetConfiguredPort();
} // namespace DebugServer
