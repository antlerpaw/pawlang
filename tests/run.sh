#!/bin/sh
# PawLang test suite: bootstrap, examples, self-hosting fixed point.
set -eu
cd "$(dirname "$0")/.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
tmp="$(cd "$tmp" && pwd)"
trap 'rm -rf "$tmp"' EXIT

echo "== stage 0: bootstrap compiler (C)"
"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c

echo "== stage 1: self-hosted compiler (PawLang)"
"$tmp/pawc-bootstrap" compiler/pawc.paw -o "$tmp/pawc.s"
"$CC" -O2 -o "$tmp/pawc" "$tmp/pawc.s" runtime/runtime.c
"$tmp/pawc" --version

echo "== fixed point: pawc compiles itself, identical assembly"
# Linux, 128 MiB. Repeatedly copying the output prefix used to exceed 512 MiB.
(ulimit -v 131072; "$tmp/pawc" compiler/pawc.paw -o "$tmp/pawc2.s")
cmp "$tmp/pawc.s" "$tmp/pawc2.s"
echo "fixed point OK"

python3 tests/compiler_test.py "$tmp/pawc-bootstrap" "$tmp/pawc"

echo "== shared string helpers (native)"
cat lib/strings.paw > "$tmp/string-helpers.paw"
sed '/^include "..\/..\/lib\/strings.paw";$/d' wasm/examples/strings.paw >> "$tmp/string-helpers.paw"
"$tmp/pawc" "$tmp/string-helpers.paw" -o "$tmp/string-helpers.s"
"$CC" -O2 -o "$tmp/string-helpers" "$tmp/string-helpers.s" runtime/runtime.c
"$tmp/string-helpers" > /dev/null

for ex in beacon hello strings swarm-manager fembo swarm-os istripper-playlist sexiarz-tools chomikbox; do
  echo "== example: $ex"
  "$tmp/pawc" "examples/$ex.paw" -o "$tmp/$ex.s"
  "$CC" -O2 -o "$tmp/$ex" "$tmp/$ex.s" runtime/runtime.c
  if [ "$ex" = sexiarz-tools ]; then "$tmp/$ex" sexary 10; fi
  if [ "$ex" = chomikbox ]; then
    rc=0
    "$tmp/$ex" > "$tmp/usage.txt" 2>&1 || rc=$?
    [ "$rc" -eq 1 ]
    grep -q "^usage: chomikbox" "$tmp/usage.txt"
  fi
  if [ "$ex" != sexiarz-tools ] && [ "$ex" != chomikbox ]; then "$tmp/$ex"; fi
done

[ "$("$tmp/beacon")" = "pex i senis" ]
"$tmp/hello" | grep -q "^610$"
"$tmp/strings" | grep -q "^antler-paw-labs!$"
"$tmp/swarm-manager" | grep -q "SHIPPED"
"$tmp/fembo" | grep -q "Kai"
# pelikan renders examples/pelikan.svg to a P3 PPM
echo "== example: pelikan"
"$tmp/pawc" examples/pelikan.paw -o "$tmp/pelikan.s"
"$CC" -O2 -o "$tmp/pelikan" "$tmp/pelikan.s" runtime/runtime.c
root="$(pwd)"
(cd "$tmp" && "$tmp/pelikan" "$root/examples/pelikan.svg" pelikan.ppm > pelikan.txt)
grep -q "^shapes: 32$" "$tmp/pelikan.txt"
head -1 "$tmp/pelikan.ppm" | grep -q "^P3$"
"$tmp/sexiarz-tools" sexary 10 | grep -q "^10.00 PLN = 67.00 Sexary$"
# swarm-os: same seed, same mission; boot banner present
"$tmp/swarm-os" 2026-12-25 > "$tmp/swarm1.txt"
"$tmp/swarm-os" 2026-12-25 > "$tmp/swarm2.txt"
cmp "$tmp/swarm1.txt" "$tmp/swarm2.txt"
grep -q "MISJA DNIA #" "$tmp/swarm1.txt"
grep -q "puppygirl module loaded" "$tmp/swarm1.txt"
# istripper-playlist: init/add/list/play/next with wrap-around
"$tmp/istripper-playlist" init "$tmp/shows.txt" > /dev/null
"$tmp/istripper-playlist" add "$tmp/shows.txt" a.mp4 notes.txt B.WEBM c.mkv \
  | grep -q "added 3"
"$tmp/istripper-playlist" list "$tmp/shows.txt" | grep -q "^1: B.WEBM$"
"$tmp/istripper-playlist" play "$tmp/shows.txt" 0 | grep -q "a.mp4 (loop)"
"$tmp/istripper-playlist" next "$tmp/shows.txt" 2 | grep -q "\[0\]: a.mp4"
echo "== LSP server (PawLang, JSON-RPC over stdio)"
"$tmp/pawc" lsp/paw-lsp.paw -o "$tmp/paw-lsp.s"
"$CC" -O2 -o "$tmp/paw-lsp" "$tmp/paw-lsp.s" runtime/runtime.c
python3 tests/lsp_test.py "$tmp/paw-lsp"

echo "== bounds checking (runtime panics, not segfaults)"
sh tests/bounds_test.sh "$tmp/pawc"

if command -v node >/dev/null 2>&1; then
  echo "== wasm backend + TempleOS Paw bundled games"
  # The WASM build regenerates tracked assets. Keep them in a scratch tree.
  mkdir "$tmp/tree"
  cp -R bootstrap compiler runtime wasm templeos-paw browser tests lib "$tmp/tree/"
  cd "$tmp/tree"
  sh wasm/build.sh
  node tests/wasm_test.mjs
  node tests/browser_test.mjs
  sh tests/wasm_arrays_parity.sh
  sh tests/wasm_strings_parity.sh
  sh tests/wasm_nested_parity.sh
  sh tests/wasm_hostenv_parity.sh
  sh tests/wasm_stdin_parity.sh
  sh tests/wasm_files_parity.sh
fi

echo "ALL TESTS PASSED"
