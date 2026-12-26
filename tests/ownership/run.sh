#!/bin/sh
# Ownership checker pilot tests. Builds pawcheck with the
# self-hosted compiler (stage 1), then checks sample programs.
# Standalone on purpose: not wired into tests/run.sh until the
# checker is integrated into pawc and DAO proposal #871 settles.
set -eu
cd "$(dirname "$0")/../.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

"$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c
"$tmp/pawc-bootstrap" compiler/pawc.paw -o "$tmp/pawc.s"
"$CC" -O2 -o "$tmp/pawc" "$tmp/pawc.s" runtime/runtime.c
"$tmp/pawc" tools/pawcheck.paw -o "$tmp/pawcheck.s"
"$CC" -O2 -o "$tmp/pawcheck" "$tmp/pawcheck.s" runtime/runtime.c

expect_ok() {
  echo "== ok: $1"
  "$tmp/pawcheck" "tests/ownership/$1" | grep -q "pawcheck: ok"
}
expect_err() {
  echo "== rejected: $1 ($2)"
  if "$tmp/pawcheck" "tests/ownership/$1" > "$tmp/out.txt" 2>&1; then
    echo "FAIL: $1 was accepted, expected rejection" >&2
    cat "$tmp/out.txt" >&2
    exit 1
  fi
  grep -q "$2" "$tmp/out.txt"
  cat "$tmp/out.txt"
}

expect_ok valid.paw
expect_err use_after_move.paw "use of moved value 's'"
expect_err mut_while_shared.paw "as mutable while it is shared-borrowed"
expect_err double_mut.paw "as mutable more than once"
expect_err move_while_borrowed.paw "cannot move 's' while it is borrowed"
expect_err escape_return_borrow.paw "cannot return a borrow of a local"

echo "OWNERSHIP TESTS PASSED"
