#!/usr/bin/env bash
# Builds PCSX2 for Linux x64 with the MCP DebugServer.
#
# Usage: scripts/build-pcsx2-linux.sh <pcsx2 source dir> [deps prefix]
#
# <pcsx2 source dir> is an upstream PCSX2 checkout. If it does not have the DebugServer yet,
# pcsx2-plugin/linux/pcsx2-debugserver.patch is applied to it (DebugServer, VMManager hooks and
# core_test tests). The patch was made against PCSX2 commit ff51412 (PCSX2_PATCH_BASE below).
#
# Dependencies:
#   * If [deps prefix] already holds PCSX2's dependencies (for example from PCSX2's own
#     .github/workflows/scripts/linux/build-dependencies-qt.sh), it is used as is.
#   * Otherwise they are installed into it from conda-forge with micromamba
#     (Qt 6.12.1, SDL3, FFmpeg, shaderc, ...), and KDDockWidgets 2.4.1 is built from source.
#     This is how the published bundle was built; it only needs github.com,
#     conda.anaconda.org and archive.ubuntu.com.
#
# Requirements: clang, lld (ld.lld), cmake >= 3.22, ninja, curl, python3.
# Output: <pcsx2 source dir>/build/bin/pcsx2-qt
set -euo pipefail

for tool in clang clang++ ld.lld cmake ninja curl python3; do
	if ! command -v "$tool" > /dev/null 2>&1; then
		echo "error: $tool not found (Ubuntu: sudo apt install clang lld cmake ninja-build curl python3)" >&2
		exit 1
	fi
done

SRC=$(realpath "${1:?usage: $0 <pcsx2 source dir> [deps prefix]}")
DEPS=$(realpath -m "${2:-$HOME/.cache/pcsx2-mcp/deps}")
WORK=$(realpath -m "${WORK:-$HOME/.cache/pcsx2-mcp/work}")
JOBS=${JOBS:-$(nproc)}
QT_VERSION=6.12.1
KDDW_VERSION=2.4.1

mkdir -p "$WORK"

HERE=$(cd "$(dirname "$0")/.." && pwd)
PATCH="$HERE/pcsx2-plugin/linux/pcsx2-debugserver.patch"
PCSX2_PATCH_BASE=ff51412

if [ ! -f "$SRC/pcsx2/DebugTools/DebugServer.cpp" ]; then
	echo "==> Applying $(basename "$PATCH") to $SRC"
	if ! git -C "$SRC" apply --check "$PATCH" 2>/dev/null; then
		echo "error: $(basename "$PATCH") does not apply to $SRC." >&2
		echo "       It was made against PCSX2 $PCSX2_PATCH_BASE; try: git -C \"$SRC\" checkout $PCSX2_PATCH_BASE" >&2
		exit 1
	fi
	git -C "$SRC" apply "$PATCH"
fi

if [ ! -f "$DEPS/lib/cmake/Qt6/Qt6Config.cmake" ]; then
	echo "==> Installing dependencies into $DEPS (conda-forge)"
	MM="$WORK/micromamba"
	if [ ! -x "$MM" ]; then
		curl -fsSL -o "$MM" https://github.com/mamba-org/micromamba-releases/releases/latest/download/micromamba-linux-64
		chmod +x "$MM"
	fi
	MAMBA_ROOT_PREFIX="$WORK/mamba" "$MM" create -y -p "$DEPS" -c conda-forge \
		"qt6-main=$QT_VERSION" "qt6-wayland=$QT_VERSION" ffmpeg sdl3 shaderc plutosvg plutovg rapidyaml=0.11.0 \
		lz4-c zstd libpng libjpeg-turbo libwebp freetype fontconfig libcurl libpcap dbus libudev \
		extra-cmake-modules wayland wayland-protocols libegl-devel xorg-libx11 xorg-libxrandr xorg-libxext \
		xorg-libxi libxkbcommon zlib pkg-config nlohmann_json pulseaudio-client alsa-lib

	# conda-forge's plutovg/plutosvg are built with meson and ship no CMake config.
	for p in plutovg:1.3.3 plutosvg:0.0.8; do
		n=${p%%:*}; v=${p##*:}
		mkdir -p "$DEPS/lib/cmake/$n"
		{
			[ "$n" = plutosvg ] && echo 'find_package(plutovg REQUIRED CONFIG)'
			echo "if(NOT TARGET $n::$n)"
			echo "  add_library($n::$n SHARED IMPORTED)"
			echo "  set_target_properties($n::$n PROPERTIES IMPORTED_LOCATION \"$DEPS/lib/lib$n.so\" INTERFACE_INCLUDE_DIRECTORIES \"$DEPS/include/$n\")"
			[ "$n" = plutosvg ] && echo '  set_property(TARGET plutosvg::plutosvg APPEND PROPERTY INTERFACE_LINK_LIBRARIES plutovg::plutovg)'
			echo "endif()"
		} > "$DEPS/lib/cmake/$n/${n}Config.cmake"
		printf 'set(PACKAGE_VERSION "%s")\nset(PACKAGE_VERSION_COMPATIBLE TRUE)\nif(PACKAGE_FIND_VERSION VERSION_GREATER PACKAGE_VERSION)\n  set(PACKAGE_VERSION_COMPATIBLE FALSE)\nendif()\n' "$v" > "$DEPS/lib/cmake/$n/${n}ConfigVersion.cmake"
	done

	# PCSX2 dlopen()s libshaderc_shared.so.1; conda names it libshaderc.so.1.
	ln -sf libshaderc.so.1 "$DEPS/lib/libshaderc_shared.so.1"
	ln -sf libshaderc_shared.so.1 "$DEPS/lib/libshaderc_shared.so"

	echo "==> Building KDDockWidgets $KDDW_VERSION"
	cd "$WORK"
	curl -fsSLO "http://archive.ubuntu.com/ubuntu/pool/universe/k/kddockwidgets/kddockwidgets_${KDDW_VERSION}+ds.orig.tar.xz"
	rm -rf kddw && mkdir kddw && tar xf "kddockwidgets_${KDDW_VERSION}+ds.orig.tar.xz" -C kddw --strip-components=1
	PATH="$DEPS/bin:$PATH" cmake -S kddw -B kddw/build -GNinja -DCMAKE_BUILD_TYPE=Release \
		-DCMAKE_C_COMPILER=clang -DCMAKE_CXX_COMPILER=clang++ \
		-DCMAKE_PREFIX_PATH="$DEPS" -DCMAKE_INSTALL_PREFIX="$DEPS" \
		-DKDDockWidgets_QT6=ON -DKDDockWidgets_FRONTENDS=qtwidgets -DKDDockWidgets_EXAMPLES=OFF \
		-DKDDockWidgets_TESTS=OFF -DKDDockWidgets_PYTHON_BINDINGS=OFF \
		-DCMAKE_SHARED_LINKER_FLAGS="-L$DEPS/lib -Wl,-rpath-link,$DEPS/lib"
	ninja -C kddw/build -j"$JOBS" install
fi

echo "==> Configuring PCSX2"
LDFLAGS="-fuse-ld=lld -L$DEPS/lib -Wl,-rpath-link,$DEPS/lib"
# cubeb (PCSX2's default audio backend) only enables PulseAudio/ALSA when the compiler finds their
# headers, and otherwise builds with no usable backend and no error. The headers from conda are in
# $DEPS/include, which cubeb doesn't search by itself. -U repeats the check in an existing build folder.
PATH="$DEPS/bin:$PATH" PKG_CONFIG_PATH="$DEPS/lib/pkgconfig:$DEPS/share/pkgconfig" \
cmake -S "$SRC" -B "$SRC/build" -GNinja \
	-DCMAKE_BUILD_TYPE=Release \
	-DCMAKE_C_COMPILER=clang -DCMAKE_CXX_COMPILER=clang++ \
	-UUSE_PULSE -UUSE_ALSA \
	-DCMAKE_C_FLAGS="${CFLAGS:+$CFLAGS }-idirafter $DEPS/include" \
	-DCMAKE_EXE_LINKER_FLAGS_INIT="$LDFLAGS" \
	-DCMAKE_MODULE_LINKER_FLAGS_INIT="$LDFLAGS" \
	-DCMAKE_SHARED_LINKER_FLAGS_INIT="$LDFLAGS" \
	-DCMAKE_PREFIX_PATH="$DEPS" \
	-DCMAKE_BUILD_RPATH="$DEPS/lib" \
	-DDISABLE_ADVANCE_SIMD=ON \
	-DUSE_BACKTRACE=OFF

if ! grep -Eq '^USE_(PULSE|ALSA):INTERNAL=1$' "$SRC/build/CMakeCache.txt"; then
	echo "error: cubeb found no PulseAudio or ALSA headers, so PCSX2 would have no sound." >&2
	echo "       Install them (Ubuntu: sudo apt install libpulse-dev libasound2-dev) and run this again." >&2
	exit 1
fi

echo "==> Building PCSX2"
PATH="$DEPS/bin:$PATH" ninja -C "$SRC/build" -j"$JOBS" pcsx2-qt core_test

echo "==> Running the DebugServer unit tests"
LD_LIBRARY_PATH="$DEPS/lib" "$SRC/build/bin/core_test" --gtest_filter='DebugServer*'

echo "Done: $SRC/build/bin/pcsx2-qt"
echo "      It loads its libraries (Qt, KDDockWidgets, ...) from $DEPS/lib, so keep that folder."
echo "      If it reports a missing .so, run it with LD_LIBRARY_PATH=\"$DEPS/lib\"."
