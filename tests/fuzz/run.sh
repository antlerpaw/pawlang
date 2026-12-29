#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
CC="${CC:-cc}"
export UBSAN_OPTIONS=halt_on_error=1
python3 tools/pawfuzz.py 67 50
# ASan+UBSan runtime build, honest leak report (leaks by design)
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
"$CC" -O1 -g -fsanitize=address,undefined -Wall -Wextra -o "$tmp/pawc-bootstrap" bootstrap/pawc.c
ASAN_OPTIONS=detect_leaks=0 "$tmp/pawc-bootstrap" compiler/pawc.paw -o "$tmp/pawc.s"
"$CC" -O1 -g -fsanitize=address,undefined -o "$tmp/pawc" "$tmp/pawc.s" runtime/runtime.c
ASAN_OPTIONS=detect_leaks=0 "$tmp/pawc" examples/hello.paw -o "$tmp/hello.s"
"$CC" -O1 -g -fsanitize=address,undefined -o "$tmp/hello" "$tmp/hello.s" runtime/runtime.c
ASAN_OPTIONS=detect_leaks=0 "$tmp/hello"
echo "leak check (expected leaks, strings/arrays leak by design):"
rc=0
ASAN_OPTIONS=detect_leaks=1 LSAN_OPTIONS=exitcode=23 "$tmp/hello" > "$tmp/leaks" 2>&1 || rc=$?
if [ "$rc" -ne 0 ]; then
  if [ "$rc" -ne 23 ] || ! grep -q 'LeakSanitizer: detected memory leaks' "$tmp/leaks"; then
    cat "$tmp/leaks" >&2
    exit 1
  fi
  grep 'SUMMARY:' "$tmp/leaks"
fi
echo "FUZZ+SANITIZER TESTS PASSED (leaks documented, not hidden)"
