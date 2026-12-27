#!/bin/sh
# Parity: wasm/examples/stdin.paw compiled by the x86-64 backend
# and by pawc-wasm must print byte-identical stdout from main()
# given the exact same stdin bytes (CRLF line, empty line, exact
# and short read_bytes, reads at EOF). The wasm host below mirrors
# runtime/runtime.c: read_line strips trailing CR/LF, an empty line
# is "" without EOF, a short read_bytes sets EOF, read_bytes(0)
# touches nothing.
# Run after wasm/build.sh (needs wasm/examples/stdin.wasm).
set -eu
cd "$(dirname "$0")/.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c
"$tmp/pawc-bootstrap" compiler/pawc.paw -o "$tmp/pawc.s"
"$CC" -O2 -o "$tmp/pawc" "$tmp/pawc.s" runtime/runtime.c
"$tmp/pawc" wasm/examples/stdin.paw -o "$tmp/stdin.s"
"$CC" -O2 -o "$tmp/stdin" "$tmp/stdin.s" runtime/runtime.c
printf 'hello paw\r\n\nabcXYZrest\ntail' | "$tmp/stdin" > "$tmp/native.txt"

printf 'hello paw\r\n\nabcXYZrest\ntail' | node --input-type=module -e '
import { readFileSync } from "node:fs";
let memory = null;
const input = readFileSync(0);
let pos = 0;
let eof = false;
let stash = new Uint8Array(0);
const dec = new TextDecoder();
const readStr = (ptr, len) =>
  dec.decode(new Uint8Array(memory.buffer, ptr, len));
const env = {
  print_i32: (v) => console.log(String(v)),
  print_str: (ptr, len) => console.log(readStr(ptr, len)),
  fb_pixel: () => {}, fb_clear: () => {}, key_poll: () => 0,
  rand_below: () => 0, beep: () => {},
  timer_now_s: () => 0, timer_ms: () => 0,
  stdin_read_line_len: () => {
    if (pos >= input.length) {
      eof = true; stash = new Uint8Array(0); return 0;
    }
    let end = input.indexOf(10, pos);
    if (end < 0) end = input.length;
    let line = input.subarray(pos, end);
    pos = end < input.length ? end + 1 : end;
    while (line.length > 0 &&
           (line[line.length - 1] === 13 ||
            line[line.length - 1] === 10)) {
      line = line.subarray(0, line.length - 1);
    }
    stash = line;
    return stash.length;
  },
  stdin_read_bytes_len: (count) => {
    const got = Math.min(count, input.length - pos);
    stash = input.subarray(pos, pos + got);
    pos += got;
    if (got < count) eof = true;
    return got;
  },
  stdin_copy: (dst) => new Uint8Array(memory.buffer).set(stash, dst),
  stdin_eof: () => (eof ? 1 : 0),
};
const { instance } = await WebAssembly.instantiate(
  readFileSync("wasm/examples/stdin.wasm"), { env });
memory = instance.exports.memory;
process.exit(instance.exports.main());
' > "$tmp/wasm.txt"

cmp "$tmp/native.txt" "$tmp/wasm.txt"
echo "stdin parity OK (native stdout == wasm stdout)"
cat "$tmp/native.txt"
