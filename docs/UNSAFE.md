# Unsafe, fuzzing, sanitizers

Developed by Antler & Paw Labs. DAO #871 passed 4/4.

Privileged builtins `exec`, `getenv`, `read_file`, `write_file`,
`exit` must be called only inside `unsafe { }` or `unsafe fn`.
`tools/pawunsafe.paw` is a lexical checker pilot written in
PawLang, not yet integrated into pawc, so pawc still compiles
what it rejects. Honest gap.

`tools/pawfuzz.py` is an original random-program fuzzer.
`tests/fuzz/run.sh` builds with ASan+UBSan (system cc as test
tool only, not language core) and reports leaks honestly:
strings and arrays leak by design until ownership drop lands.
