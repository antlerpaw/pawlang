#!/bin/sh
# Build PawBrowser: PawLang -> WAT (pawc-wasm, itself PawLang)
# -> browser.wasm (wat2wasm). No JavaScript logic in the browser
# engine; index.html is thin host glue only.
set -eu
cd "$(dirname "$0")/.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c
"$tmp/pawc-bootstrap" wasm/pawc-wasm.paw -o "$tmp/pawc-wasm.s"
"$CC" -O2 -o "$tmp/pawc-wasm" "$tmp/pawc-wasm.s" runtime/runtime.c
"$tmp/pawc-wasm" browser/browser.paw -o "$tmp/browser.wat"
node wasm/wat2wasm.mjs "$tmp/browser.wat" browser/browser.wasm
echo "PawBrowser build OK"
