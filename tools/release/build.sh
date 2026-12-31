#!/bin/sh
# Builds the programs for release, for the system this runs on:
#
#   tools/release/build.sh            writes build/release/fknip-<os>-<cpu>[-musl]
#
# There are two for Linux. The one linked with glibc is the fastest and needs glibc 2.34. The one
# linked with musl holds all it needs and runs on every distribution, but its memory allocator
# makes threads wait for each other: 20 to 60 % slower on large projects. Building it takes the
# package `musl-dev`.
#
# On x86-64 they run on processors from 2009 on (x86-64-v2). AVX2 made no difference in speed. Below
# that level numbers are rounded by calls to the C library.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p build/release
version=$(node tools/release/version.cjs)

# The notices that go with the programs are those of the toolchain that builds them.
if ! cmp "$(dirname "$(readlink -f "$(command -v blood)")")/THIRD-PARTY-NOTICES.md" npm/BLOOD_NOTICES.md; then
  echo "copy the notices of this version of Blood to npm/BLOOD_NOTICES.md" >&2
  exit 1
fi

build() { # name, target
  program="build/release/fknip-$1"
  blood build apps/fknip --target "$2" --opt 3 --lto full -o "$program"
  printed=$("$program" --version)
  if [ "$printed" != "$version" ]; then
    echo "$program prints version $printed instead of $version" >&2
    exit 1
  fi
}

case "$(uname -s) $(uname -m)" in
  "Linux x86_64") cpu=x64 llvm=x86_64; export BLOOD_CPU=x86-64-v2 ;;
  "Linux aarch64") cpu=arm64 llvm=aarch64; export BLOOD_CPU=generic ;;
  "Darwin arm64") build darwin-arm64 macos-arm64; exit ;;
  *) echo "no release is made for $(uname -s) $(uname -m)" >&2; exit 2 ;;
esac

build "linux-$cpu" "linux-$cpu" &
build "linux-$cpu-musl" "$llvm-unknown-linux-musl"
wait $!

symbols=$(objdump -T "build/release/fknip-linux-$cpu")
needed=$(echo "$symbols" | grep -o 'GLIBC_2\.[0-9]*' | sort -uV | tail -1)
if [ "$needed" != GLIBC_2.34 ]; then
  echo "the program needs $needed, npm/fknip.js expects 2.34. What needs it:" >&2
  echo "$symbols" | grep "$needed" >&2
  exit 1
fi
