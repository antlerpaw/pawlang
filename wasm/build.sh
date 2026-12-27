#!/bin/sh
# Build pawc-wasm (PawLang, via the C bootstrap + runtime), then
# compile the wasm examples and the bundled TempleOS Paw programs.
set -eu
cd "$(dirname "$0")/.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c
"$tmp/pawc-bootstrap" wasm/pawc-wasm.paw -o "$tmp/pawc-wasm.s"
"$CC" -O2 -o "$tmp/pawc-wasm" "$tmp/pawc-wasm.s" runtime/runtime.c
"$tmp/pawc-wasm" --version

build_wasm() {
  src="$1"; out="$2"
  "$tmp/pawc-wasm" "$src" -o "$tmp/out.wat"
  node wasm/wat2wasm.mjs "$tmp/out.wat" "$out"
}

mkdir -p wasm/examples templeos-paw/wasm
build_wasm wasm/examples/fib.paw wasm/examples/fib.wasm
build_wasm wasm/examples/gaps.paw wasm/examples/gaps.wasm
build_wasm wasm/examples/arrays.paw wasm/examples/arrays.wasm
build_wasm wasm/examples/strings.paw wasm/examples/strings.wasm
build_wasm wasm/examples/nested.paw wasm/examples/nested.wasm
build_wasm wasm/examples/hostenv.paw wasm/examples/hostenv.wasm
build_wasm wasm/examples/stdin.paw wasm/examples/stdin.wasm
build_wasm wasm/examples/files.paw wasm/examples/files.wasm
build_wasm templeos-paw/templeos.paw templeos-paw/wasm/templeos.wasm
build_wasm templeos-paw/snake.paw templeos-paw/wasm/snake.wasm
build_wasm templeos-paw/puppygirl.paw templeos-paw/wasm/puppygirl.wasm
build_wasm browser/browser.paw browser/browser.wasm
echo "wasm build OK"
