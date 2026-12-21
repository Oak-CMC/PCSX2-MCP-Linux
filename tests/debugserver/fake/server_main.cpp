// SPDX-License-Identifier: MIT
//
// Runs a DebugServer (original or Linux port) on top of FakeEmu.
// Usage: <binary> <port>
// The server stops when stdin is closed or on SIGINT/SIGTERM.

#include "DebugServer.h"

#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <unistd.h>

static volatile sig_atomic_t g_quit = 0;
static void onSignal(int) { g_quit = 1; }

int main(int argc, char** argv)
{
	const int port = argc > 1 ? std::atoi(argv[1]) : 21512;
	std::signal(SIGINT, onSignal);
	std::signal(SIGTERM, onSignal);
	std::signal(SIGPIPE, SIG_DFL); // like PCSX2: a SIGPIPE would kill the process

	DebugServer::Start(port);
	std::fprintf(stdout, "READY %d\n", port);
	std::fflush(stdout);

	char buf[64];
	while (!g_quit)
	{
		const ssize_t n = read(STDIN_FILENO, buf, sizeof(buf));
		if (n <= 0)
			break;
	}
	DebugServer::Stop();
	return 0;
}
