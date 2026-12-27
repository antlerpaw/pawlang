#!/bin/sh
# Parity: wasm/examples/hostenv.paw compiled by the x86-64 backend
# and by pawc-wasm must print byte-identical stdout from main()
# given the same environment variable and argv.
# Run after wasm/build.sh (needs wasm/examples/hostenv.wasm).
set -eu
cd "$(dirname "$0")/.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c
"$tmp/pawc-bootstrap" compiler/pawc.paw -o "$tmp/pawc.s"
"$CC" -O2 -o "$tmp/pawc" "$tmp/pawc.s" runtime/runtime.c
"$tmp/pawc" wasm/examples/hostenv.paw -o "$tmp/hostenv.s"
"$CC" -O2 -o "$tmp/hostenv" "$tmp/hostenv.s" runtime/runtime.c
PAW_TEST_ENV=orgia-67 "$tmp/hostenv" alpha beta > "$tmp/native.txt"

PAW_TEST_ENV=orgia-67 node --input-type=module -e '
import { readFileSync } from "node:fs";
let memory = null;
const argv = ["hostenv", "alpha", "beta"];
const enc = new TextEncoder();
const dec = new TextDecoder();
const readStr = (ptr, len) =>
  dec.decode(new Uint8Array(memory.buffer, ptr, len));
const envValue = (ptr, len) => process.env[readStr(ptr, len)] ?? "";
const argValue = (i) => (i >= 0 && i < argv.length ? argv[i] : "");
const env = {
  print_i32: (v) => console.log(String(v)),
  print_str: (ptr, len) => console.log(readStr(ptr, len)),
  fb_pixel: () => {}, fb_clear: () => {}, key_poll: () => 0,
  rand_below: () => 0, beep: () => {},
  timer_now_s: () => 0, timer_ms: () => 0,
  env_len: (ptr, len) => enc.encode(envValue(ptr, len)).length,
  env_copy: (ptr, len, dst) =>
    new Uint8Array(memory.buffer).set(enc.encode(envValue(ptr, len)), dst),
  arg_count: () => argv.length,
  arg_len: (i) => enc.encode(argValue(i)).length,
  arg_copy: (i, dst) =>
    new Uint8Array(memory.buffer).set(enc.encode(argValue(i)), dst),
  write_stdout: (ptr, len) => process.stdout.write(readStr(ptr, len)),
};
const { instance } = await WebAssembly.instantiate(
  readFileSync("wasm/examples/hostenv.wasm"), { env });
memory = instance.exports.memory;
process.exit(instance.exports.main());
' > "$tmp/wasm.txt"

cmp "$tmp/native.txt" "$tmp/wasm.txt"
echo "hostenv parity OK (native stdout == wasm stdout)"
cat "$tmp/native.txt"
