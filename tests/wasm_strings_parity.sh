#!/bin/sh
# Parity: wasm/examples/strings.paw compiled by the x86-64 backend
# and by pawc-wasm must print byte-identical stdout from main().
# Run after wasm/build.sh (needs wasm/examples/strings.wasm).
set -eu
cd "$(dirname "$0")/.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c
"$tmp/pawc-bootstrap" compiler/pawc.paw -o "$tmp/pawc.s"
"$CC" -O2 -o "$tmp/pawc" "$tmp/pawc.s" runtime/runtime.c
cat lib/strings.paw > "$tmp/strings.paw"
sed '/^include "..\/..\/lib\/strings.paw";$/d' wasm/examples/strings.paw >> "$tmp/strings.paw"
"$tmp/pawc" "$tmp/strings.paw" -o "$tmp/strings.s"
"$CC" -O2 -o "$tmp/strings-native" "$tmp/strings.s" runtime/runtime.c
"$tmp/strings-native" > "$tmp/native.txt"

node --input-type=module -e '
import { readFileSync } from "node:fs";
let memory = null;
const env = {
  print_i32: (v) => console.log(String(v)),
  print_str: (ptr, len) => console.log(
    new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, len))),
  fb_pixel: () => {}, fb_clear: () => {}, key_poll: () => 0,
  rand_below: () => 0, beep: () => {},
  timer_now_s: () => 0, timer_ms: () => 0,
};
const { instance } = await WebAssembly.instantiate(
  readFileSync("wasm/examples/strings.wasm"), { env });
memory = instance.exports.memory;
process.exit(instance.exports.main());
' > "$tmp/wasm.txt"

cmp "$tmp/native.txt" "$tmp/wasm.txt"
echo "strings parity OK (native stdout == wasm stdout)"
cat "$tmp/native.txt"
