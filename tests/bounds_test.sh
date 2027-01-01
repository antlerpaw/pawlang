#!/bin/sh
# Bounds-checking tests for the PawLang runtime.
# Usage: tests/bounds_test.sh [path-to-pawc]
# Without an argument it bootstraps pawc itself. tests/run.sh passes
# the pawc it already built. Every panic case must exit with code 1
# (a segfault would be 139) and print the expected panic message.
set -u
cd "$(dirname "$0")/.."
CC="${CC:-cc}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

if [ $# -ge 1 ]; then
  pawc="$1"
else
  "$CC" -O2 -Wall -o "$tmp/pawc-bootstrap" bootstrap/pawc.c || exit 1
  "$tmp/pawc-bootstrap" compiler/pawc.paw -o "$tmp/pawc.s" || exit 1
  "$CC" -O2 -Wall -Wextra -o "$tmp/pawc" "$tmp/pawc.s" runtime/runtime.c || exit 1
  pawc="$tmp/pawc"
fi

pass=0
fail=0

# expect_panic <name> <expected-stderr-substring> <command...>
expect_panic() {
  name="$1"; expected="$2"; shift 2
  "$@" > "$tmp/out.txt" 2> "$tmp/err.txt"
  rc=$?
  if [ "$rc" -ne 1 ]; then
    echo "FAIL $name: expected exit 1, got $rc"
    cat "$tmp/out.txt" "$tmp/err.txt"
    fail=$((fail + 1)); return
  fi
  if ! grep -qF "$expected" "$tmp/err.txt"; then
    echo "FAIL $name: stderr missing: $expected"
    cat "$tmp/err.txt"
    fail=$((fail + 1)); return
  fi
  if grep -q "should-not-reach" "$tmp/out.txt"; then
    echo "FAIL $name: program kept running after the panic point"
    fail=$((fail + 1)); return
  fi
  echo "ok $name (panic, exit 1)"
  pass=$((pass + 1))
}

# compile_paw <name>: builds tests/bounds/<name>.paw into $tmp/<name>
compile_paw() {
  "$pawc" "tests/bounds/$1.paw" -o "$tmp/$1.s" &&
    "$CC" -O2 -Wall -Wextra -o "$tmp/$1" "$tmp/$1.s" runtime/runtime.c
}

echo "== bounds: valid access still works"
if compile_paw valid && "$tmp/valid" > "$tmp/valid.txt" 2> "$tmp/valid.err"; then
  ok=1
  for want in 60 99 4 40 10000 49995000 112 119 3 aw 0 A bounds-valid-ok; do
    grep -qx "$want" "$tmp/valid.txt" || { echo "FAIL valid: missing line: $want"; ok=0; }
  done
  if [ "$ok" -eq 1 ]; then echo "ok valid"; pass=$((pass + 1));
  else cat "$tmp/valid.txt" "$tmp/valid.err"; fail=$((fail + 1)); fi
else
  echo "FAIL valid: build or run failed"
  cat "$tmp/valid.err" 2>/dev/null
  fail=$((fail + 1))
fi

echo "== bounds: PawLang programs that must panic"
for spec in \
  "array_oob_read|pawlang: panic: array index 3 out of bounds (len 3) on read" \
  "array_oob_write|pawlang: panic: array index 3 out of bounds (len 3) on write" \
  "array_negative_read|pawlang: panic: array index -1 out of bounds (len 3) on read" \
  "array_negative_write|pawlang: panic: array index -1 out of bounds (len 3) on write" \
  "string_oob|pawlang: panic: string index 3 out of bounds (len 3)" \
  "string_negative|pawlang: panic: string index -1 out of bounds (len 3)" \
  "substr_oob|pawlang: panic: substr start 4 length 1 out of bounds (len 3)" \
  "substr_negative|pawlang: panic: substr start -1 length 1 out of bounds (len 3)" \
  "substr_negative_len|pawlang: panic: substr start 0 length -1 out of bounds (len 3)" \
  "chr_oob|pawlang: panic: chr value 256 out of bounds (byte range 0..255)" \
  "read_bytes_negative|pawlang: panic: read_bytes count -1 out of bounds (must be >= 0)" \
  "pop_empty|pawlang: panic: pop from empty array (len 0)" \
  "pop_null|pawlang: panic: pop on null array" \
  "remove_oob|pawlang: panic: array index 3 out of bounds (len 3) on remove" \
  "remove_negative|pawlang: panic: array index -1 out of bounds (len 3) on remove" \
  "remove_null|pawlang: panic: array index 0 out of bounds (len 0, null array) on remove" \
  "insert_oob|pawlang: panic: array index 4 out of bounds (len 3) on insert" \
  "insert_negative|pawlang: panic: array index -1 out of bounds (len 3) on insert" \
  "insert_null|pawlang: panic: array index 0 out of bounds (len 0, null array) on insert" \
  "reverse_null|pawlang: panic: reverse on null array" \
  "sort_null|pawlang: panic: sort on null array" \
  "contains_null|pawlang: panic: contains on null array" \
  "index_of_null|pawlang: panic: index_of on null array" \
  "count_null|pawlang: panic: count on null array" \
  "countgt_null|pawlang: panic: countgt on null array" \
  "countlt_null|pawlang: panic: countlt on null array" \
  "counteq_null|pawlang: panic: counteq on null array" \
  "sum_null|pawlang: panic: sum on null array" \
  "avg_null|pawlang: panic: avg on null array" \
  "avg_empty|pawlang: panic: avg on empty array" \
  "median_null|pawlang: panic: median on null array" \
  "median_empty|pawlang: panic: median on empty array" \
  "product_null|pawlang: panic: product on null array" \
  "min_null|pawlang: panic: min on null array" \
  "min_empty|pawlang: panic: min on empty array" \
  "max_null|pawlang: panic: max on null array" \
  "max_empty|pawlang: panic: max on empty array" \
  "range_null|pawlang: panic: range on null array" \
  "range_empty|pawlang: panic: range on empty array" \
  "mode_null|pawlang: panic: mode on null array" \
  "mode_empty|pawlang: panic: mode on empty array" \
  "unique_null|pawlang: panic: unique on null array" \
  "variance_null|pawlang: panic: variance on null array" \
  "variance_empty|pawlang: panic: variance on empty array" \
  "stddev_null|pawlang: panic: stddev on null array" \
  "stddev_empty|pawlang: panic: stddev on empty array" \
  "rms_null|pawlang: panic: rms on null array" \
  "rms_empty|pawlang: panic: rms on empty array" \
  "sumsq_null|pawlang: panic: sumsq on null array" \
  "sumabs_null|pawlang: panic: sumabs on null array" \
  "meanabs_null|pawlang: panic: meanabs on null array" \
  "meanabs_empty|pawlang: panic: meanabs on empty array" \
  "maxabs_null|pawlang: panic: maxabs on null array" \
  "maxabs_empty|pawlang: panic: maxabs on empty array" \
  "minabs_null|pawlang: panic: minabs on null array" \
  "minabs_empty|pawlang: panic: minabs on empty array" \
  "argmin_null|pawlang: panic: argmin on null array" \
  "argmin_empty|pawlang: panic: argmin on empty array" \
  "argmax_null|pawlang: panic: argmax on null array" \
  "argmax_empty|pawlang: panic: argmax on empty array" \
  "argmaxabs_null|pawlang: panic: argmaxabs on null array" \
  "argmaxabs_empty|pawlang: panic: argmaxabs on empty array" \
  "argminabs_null|pawlang: panic: argminabs on null array" \
  "argminabs_empty|pawlang: panic: argminabs on empty array" \
  "medianabs_null|pawlang: panic: medianabs on null array" \
  "medianabs_empty|pawlang: panic: medianabs on empty array" \
  "modeabs_null|pawlang: panic: modeabs on null array" \
  "modeabs_empty|pawlang: panic: modeabs on empty array" \
  "rangeabs_null|pawlang: panic: rangeabs on null array" \
  "rangeabs_empty|pawlang: panic: rangeabs on empty array" \
  "productabs_null|pawlang: panic: productabs on null array" \
  "uniqueabs_null|pawlang: panic: uniqueabs on null array" \
  "countabs_null|pawlang: panic: countabs on null array" \
  "containsabs_null|pawlang: panic: containsabs on null array" \
  "indexofabs_null|pawlang: panic: indexofabs on null array" \
  "lastindexofabs_null|pawlang: panic: lastindexofabs on null array" \
  "varianceabs_null|pawlang: panic: varianceabs on null array" \
  "varianceabs_empty|pawlang: panic: varianceabs on empty array" \
  "stddevabs_null|pawlang: panic: stddevabs on null array" \
  "stddevabs_empty|pawlang: panic: stddevabs on empty array" \
  "rmsabs_null|pawlang: panic: rmsabs on null array" \
  "rmsabs_empty|pawlang: panic: rmsabs on empty array" \
  "sumsqabs_null|pawlang: panic: sumsqabs on null array" \
  "midrangeabs_null|pawlang: panic: midrangeabs on null array" \
  "midrangeabs_empty|pawlang: panic: midrangeabs on empty array" \
  "meandevabs_null|pawlang: panic: meandevabs on null array" \
  "meandevabs_empty|pawlang: panic: meandevabs on empty array" \
  "madabs_null|pawlang: panic: madabs on null array" \
  "madabs_empty|pawlang: panic: madabs on empty array"
do
  name="${spec%%|*}"; expected="${spec#*|}"
  if compile_paw "$name"; then
    expect_panic "$name" "$expected" "$tmp/$name"
  else
    echo "FAIL $name: build failed"
    fail=$((fail + 1))
  fi
done

echo "== bounds: runtime harness (pop, null array, overflow sizes)"
if "$CC" -O2 -Wall -Wextra -o "$tmp/runtime_harness" \
     tests/bounds/runtime_harness.c runtime/runtime.c; then
  if "$tmp/runtime_harness" valid > "$tmp/harness.txt" 2>&1 &&
     grep -qx "runtime-harness-valid-ok" "$tmp/harness.txt"; then
    echo "ok harness-valid"; pass=$((pass + 1))
  else
    echo "FAIL harness-valid"; cat "$tmp/harness.txt"; fail=$((fail + 1))
  fi
  expect_panic "pop-empty" \
    "pawlang: panic: pop from empty array (len 0)" \
    "$tmp/runtime_harness" pop-empty
  expect_panic "push-null" \
    "pawlang: panic: push on null array" \
    "$tmp/runtime_harness" push-null
  expect_panic "get-null" \
    "pawlang: panic: array index 0 out of bounds (len 0, null array) on read" \
    "$tmp/runtime_harness" get-null
  expect_panic "set-null" \
    "pawlang: panic: array index 0 out of bounds (len 0, null array) on write" \
    "$tmp/runtime_harness" set-null
  expect_panic "read-bytes-huge" \
    "pawlang: panic: read_bytes count" \
    "$tmp/runtime_harness" read-bytes-huge
else
  echo "FAIL harness: build failed"
  fail=$((fail + 1))
fi

echo "bounds tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
