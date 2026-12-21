# SPDX-License-Identifier: MIT
#
# Differential test harness for the PCSX2 DebugServer.
#
# Builds two servers on top of the same deterministic fake emulator (FakeEmu):
#   ds_original : pcsx2-plugin/DebugServer.cpp, the original Windows source,
#                 compiled unmodified against the PCSX2 API it targets.
#   ds_linux    : pcsx2-plugin/linux/DebugServer.cpp, the Linux port, compiled
#                 against the current PCSX2 API.
# The Node test suite (tests/debugserver.test.mjs) drives both over TCP and
# requires byte-identical responses.

cmake_minimum_required(VERSION 3.16)
project(pcsx2_debugserver_diff CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
find_package(Threads REQUIRED)

set(PLUGIN_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../pcsx2-plugin" CACHE PATH "pcsx2-plugin directory")
set(FAKE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/fake")

# DebugServer.cpp includes "DebugInterface.h" etc. with quotes, which are looked
# up next to the source file first. Copy each source into its own directory so
# only the fake headers can be found.
foreach(flavour original linux)
	if(flavour STREQUAL "original")
		set(src_dir "${PLUGIN_DIR}")
	else()
		set(src_dir "${PLUGIN_DIR}/linux")
	endif()
	set(dst "${CMAKE_CURRENT_BINARY_DIR}/src_${flavour}")
	configure_file("${src_dir}/DebugServer.cpp" "${dst}/DebugServer.cpp" COPYONLY)
	configure_file("${src_dir}/DebugServer.h" "${dst}/DebugServer.h" COPYONLY)

	add_executable(ds_${flavour}
		"${dst}/DebugServer.cpp"
		"${FAKE_DIR}/FakeEmu.cpp"
		"${FAKE_DIR}/FakeApi.cpp"
		"${FAKE_DIR}/server_main.cpp")
	target_include_directories(ds_${flavour} PRIVATE "${dst}" "${FAKE_DIR}" "${FAKE_DIR}/include")
	target_link_libraries(ds_${flavour} PRIVATE Threads::Threads)
	target_compile_options(ds_${flavour} PRIVATE -Wall -Wno-unused-variable -Wno-unused-function)
endforeach()

target_compile_definitions(ds_original PRIVATE FAKE_ORIGINAL_API=1)
# The original relied on MSVC pulling in <unordered_map> transitively.
target_compile_options(ds_original PRIVATE -include unordered_map -Wno-sign-compare)
