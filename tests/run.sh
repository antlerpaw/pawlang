#!/bin/sh
# PawLang test suite: bootstrap, examples, self-hosting fixed point.
set -eu
cd "$(dirname "$0")/.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

echo "== stage 0: bootstrap compiler (C)"
"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c

echo "== stage 1: self-hosted compiler (PawLang)"
"$tmp/pawc-bootstrap" compiler/pawc.paw -o "$tmp/pawc.s"
"$CC" -O2 -o "$tmp/pawc" "$tmp/pawc.s" runtime/runtime.c
"$tmp/pawc" --version

echo "== fixed point: pawc compiles itself, identical assembly"
"$tmp/pawc" compiler/pawc.paw -o "$tmp/pawc2.s"
cmp "$tmp/pawc.s" "$tmp/pawc2.s"
echo "fixed point OK"

for ex in hello strings swarm-manager fembo swarm-os istripper-playlist; do
  echo "== example: $ex"
  "$tmp/pawc" "examples/$ex.paw" -o "$tmp/$ex.s"
  "$CC" -O2 -o "$tmp/$ex" "$tmp/$ex.s" runtime/runtime.c
  "$tmp/$ex"
done

"$tmp/hello" | grep -q "^610$"
"$tmp/strings" | grep -q "^antler-paw-labs!$"
"$tmp/swarm-manager" | grep -q "SHIPPED"
"$tmp/fembo" | grep -q "Kai"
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

echo "ALL TESTS PASSED"
