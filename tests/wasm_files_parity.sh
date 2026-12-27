#!/bin/sh
# Parity: wasm/examples/files.paw compiled by the x86-64 backend
# and by pawc-wasm must print byte-identical stdout from main()
# and leave byte-identical files behind, each run in its own
# empty directory (write/read/truncate, failed writes return 1,
# exec true/false/exit 67/empty, exec printf redirect read back).
# The wasm host below mirrors runtime/runtime.c: read_file error
# is -1 from file_read_len (the wrapper traps, like native
# exit(1)), write_file is 0/1, exec is the shell exit status.
# Run after wasm/build.sh (needs wasm/examples/files.wasm).
set -eu
cd "$(dirname "$0")/.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/native" "$tmp/wasm"

"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c
"$tmp/pawc-bootstrap" compiler/pawc.paw -o "$tmp/pawc.s"
"$CC" -O2 -o "$tmp/pawc" "$tmp/pawc.s" runtime/runtime.c
"$tmp/pawc" wasm/examples/files.paw -o "$tmp/files.s"
"$CC" -O2 -o "$tmp/files" "$tmp/files.s" runtime/runtime.c
(cd "$tmp/native" && "$tmp/files" > "$tmp/native.txt")

PAW_WASM="$(pwd)/wasm/examples/files.wasm"
export PAW_WASM
(cd "$tmp/wasm" && node --input-type=module -e '
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
let memory = null;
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
  file_read_len: (ptr, len) => {
    try {
      stash = readFileSync(readStr(ptr, len));
    } catch {
      stash = new Uint8Array(0);
      return -1;
    }
    return stash.length;
  },
  file_copy: (dst) => new Uint8Array(memory.buffer).set(stash, dst),
  file_write: (pPtr, pLen, cPtr, cLen) => {
    try {
      writeFileSync(readStr(pPtr, pLen),
                    new Uint8Array(memory.buffer, cPtr, cLen));
      return 0;
    } catch {
      return 1;
    }
  },
  exec: (ptr, len) => {
    const cmd = readStr(ptr, len);
    if (cmd === "") return 0; // system("") is 0 on native
    const r = spawnSync(cmd,
                        { shell: "/bin/sh", stdio: "inherit" });
    return r.status === null ? -1 : r.status;
  },
};
const { instance } = await WebAssembly.instantiate(
  readFileSync(process.env.PAW_WASM), { env });
memory = instance.exports.memory;
process.exit(instance.exports.main());
' > "$tmp/wasm.txt")

cmp "$tmp/native.txt" "$tmp/wasm.txt"
for f in paw-out.txt paw-exec.txt paw-final.txt; do
  cmp "$tmp/native/$f" "$tmp/wasm/$f"
done
echo "files parity OK (native stdout+files == wasm stdout+files)"
cat "$tmp/native.txt"
