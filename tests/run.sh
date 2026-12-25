#!/bin/sh
# PawLang test suite: bootstrap, examples, self-hosting fixed point.
set -eu
cd "$(dirname "$0")/.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

echo "== stage 0: bootstrap compiler (C)"
"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" src/pawc.c

echo "== stage 1: self-hosted compiler (PawLang)"
"$tmp/pawc-bootstrap" selfhost/pawc.paw -o "$tmp/pawc.s"
"$CC" -O2 -o "$tmp/pawc" "$tmp/pawc.s" src/runtime.c
"$tmp/pawc" --version

echo "== fixed point: pawc compiles itself, identical assembly"
"$tmp/pawc" selfhost/pawc.paw -o "$tmp/pawc2.s"
cmp "$tmp/pawc.s" "$tmp/pawc2.s"
echo "fixed point OK"

for ex in hello strings swarm-manager fembo; do
  echo "== example: $ex"
  "$tmp/pawc" "examples/$ex.paw" -o "$tmp/$ex.s"
  "$CC" -O2 -o "$tmp/$ex" "$tmp/$ex.s" src/runtime.c
  "$tmp/$ex"
done

"$tmp/hello" | grep -q "^610$"
"$tmp/strings" | grep -q "^antler-paw-labs!$"
"$tmp/swarm-manager" | grep -q "SHIPPED"
"$tmp/fembo" | grep -q "Kai"
echo "ALL TESTS PASSED"
