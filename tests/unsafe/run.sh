#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
CC="${CC:-cc}"; tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c
"$tmp/pawc-bootstrap" compiler/pawc.paw -o "$tmp/pawc.s"
"$CC" -O2 -o "$tmp/pawc" "$tmp/pawc.s" runtime/runtime.c
"$tmp/pawc" tools/pawunsafe.paw -o "$tmp/pawunsafe.s"
"$CC" -O2 -o "$tmp/pawunsafe" "$tmp/pawunsafe.s" runtime/runtime.c
"$tmp/pawunsafe" tests/unsafe/valid.paw | grep -q "pawunsafe: ok"
if "$tmp/pawunsafe" tests/unsafe/invalid.paw > "$tmp/out" 2>&1; then echo FAIL accepted; exit 1; fi
grep -q "outside unsafe" "$tmp/out"; cat "$tmp/out"
echo "UNSAFE TESTS PASSED"
