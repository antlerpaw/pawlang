#!/usr/bin/env python3
"""Generate valid native programs and compare their output with a Python model."""
import os
from pathlib import Path
import random
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
CC = os.environ.get("CC", "cc")


def program(rng):
    x, y = rng.randint(-100, 100), rng.randint(1, 20)
    # Native signed division truncates toward zero. The remainder has x's sign.
    quotient = abs(x) // y * (-1 if x < 0 else 1)
    values = {"+": x + y, "-": x - y, "*": x * y, "%": x - quotient * y}
    op = rng.choice(list(values))
    length = rng.randint(0, 5)
    src = f'''fn main() -> int {{
    let x: int = {x};
    let y: int = {y};
    print(int_to_str(x {op} y));
    let s: string = "paw";
    print(substr(s, 0, {length}));
    return 0;
}}'''
    return src, f"{values[op]}\n{'paw'[:length]}\n"


def fuzz(tmp, seed, n):
    rng = random.Random(seed)
    boot, pawc = tmp / "pawc-bootstrap", tmp / "pawc"
    asm, runtime = tmp / "pawc.s", ROOT / "runtime/runtime.c"
    subprocess.run([CC, "-O2", "-o", boot, ROOT / "bootstrap/pawc.c"], check=True)
    subprocess.run([boot, ROOT / "compiler/pawc.paw", "-o", asm], check=True)
    subprocess.run([CC, "-O2", "-o", pawc, asm, runtime], check=True)
    src, asm, exe = tmp / "f.paw", tmp / "f.s", tmp / "f"
    env = dict(os.environ, ASAN_OPTIONS="detect_leaks=0", UBSAN_OPTIONS="halt_on_error=1")
    for i in range(n):
        code, expected = program(rng)
        src.write_text(code)
        try:
            subprocess.run([pawc, src, "-o", asm], check=True, timeout=10)
            subprocess.run([CC, "-O1", "-fsanitize=address,undefined",
                            "-o", exe, asm, runtime], check=True, timeout=30)
            result = subprocess.run([exe], stdout=subprocess.PIPE, text=True,
                                    check=True, timeout=5, env=env)
            if result.stdout != expected:
                raise ValueError(f"expected {expected!r}, got {result.stdout!r}")
        except (subprocess.SubprocessError, ValueError) as error:
            raise SystemExit(f"pawfuzz failed at seed={seed} case={i}\n{code}\n{error}") from error
    print(f"pawfuzz: seed={seed} n={n} ok={n} panic=0 crash=0")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        fuzz(Path(directory), int(sys.argv[1]) if len(sys.argv) > 1 else 67,
             int(sys.argv[2]) if len(sys.argv) > 2 else 50)
