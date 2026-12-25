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

for ex in hello strings swarm-manager fembo; do
  echo "== example: $ex"
  "$tmp/pawc" "examples/$ex.paw" -o "$tmp/$ex.s"
  "$CC" -O2 -o "$tmp/$ex" "$tmp/$ex.s" runtime/runtime.c
  "$tmp/$ex"
done

"$tmp/hello" | grep -q "^610$"
"$tmp/strings" | grep -q "^antler-paw-labs!$"
"$tmp/swarm-manager" | grep -q "SHIPPED"
"$tmp/fembo" | grep -q "Kai"
echo "== LSP server (PawLang, JSON-RPC over stdio)"
"$tmp/pawc" lsp/paw-lsp.paw -o "$tmp/paw-lsp.s"
"$CC" -O2 -o "$tmp/paw-lsp" "$tmp/paw-lsp.s" runtime/runtime.c
python3 tests/lsp_test.py "$tmp/paw-lsp"

echo "ALL TESTS PASSED"
