"""Native compiler contract. Run from the repository root with stage 0 and 1."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def run(*args, error=None):
    result = subprocess.run(args, capture_output=True, timeout=15)
    if error is None:
        assert result.returncode == 0 and not result.stderr, (args, result)
    else:
        assert result.returncode == 1 and not result.stdout, (args, result)
        assert error.encode() in result.stderr, (args, error, result.stderr)
    return result.stdout


def program(body):
    return "fn main() -> int { " + body + " return 0; }"


bad = [
    ("no main", "fn helper() {}"),
    ("main must take", "fn main(x: int) {}"),
    ("main must take", 'fn main() -> string { return ""; }'),
    ("duplicate or reserved function", "fn main() {} fn main() {}"),
    ("duplicate or reserved function", "fn contains() {} fn main() {}"),
    ("duplicate global", "let a: int; let a: int; fn main() {}"),
    ("duplicate local", "fn f(a: int, a: int) {} fn main() {}"),
    ("duplicate local", program("let i: int; { let i: int; }")),
    ("unknown variable", program("print(i); let i: int;")),
    ("unknown variable", program("if (true) { let a: int; } print(a);")),
    ("void variable", "fn f(x: void) {} fn main() {}"),
    ("void variable", program("let v: void;")),
    ("too many parameters", "fn f(a:int,b:int,c:int,d:int,e:int,f:int,g:int) {} fn main() {}"),
    ("wrong argument count", "fn f(a: int) {} fn main() { f(); }"),
    ("wrong argument count", "fn f() {} fn main() { f(1); }"),
    ("wrong argument count", program("print();")),
    ("wrong argument count", program("arg_count(1);")),
    ("wrong argument count", program('substr("abc", 1);')),
    ("unknown function", program("unknown();")),
    ("missing return value", "fn main() -> int { return; }"),
    ("type mismatch", "fn main() { return 1; }"),
    ("type mismatch", 'fn main() -> int { return "no"; }'),
    ("type mismatch", "fn f(s: string) {} fn main() { f(42); }"),
    ("type mismatch", 'let s: string = 1; fn main() {}'),
    ("type mismatch", program('let s: string; s = 1;')),
    ("type mismatch", program('print("no" + 1);')),
    ("type mismatch", program('print("no" == 1);')),
    ("type mismatch", program("print(print(1));")),
    ("type mismatch", program("len(7);")),
    ("type mismatch", program("if (1) {}")),
    ("type mismatch", program("while (!1) {}")),
    ("type mismatch", program("if (true && 1) {}")),
    ("type mismatch", program('contains("abc", "a");')),
    ("type mismatch", program('let xs: string[] = ["ok", 42];')),
    ("type mismatch", program('let xs: int[][] = [[], ["x"]];')),
    ("type mismatch", program('let xs: int[] = []; xs[0] = "no";')),
    ("type mismatch", program('let xs: int[] = []; push(xs, "no");')),
    ("type mismatch", program('insert([1], 0, "no");')),
    ("type mismatch", program('sum(["no"]);')),
    ("type mismatch", program('sort(["no"]);')),
    ("type mismatch", program('sort([[1]]);')),
    ("type mismatch", program('print("abc"[true]);')),
    ("indexed assignment requires an array", program('let s: string = "abc"; s[0] = 0;')),
    ("expected array or string", program("print(1[0]);")),
    ("identifier longer", program("let " + "x" * 256 + ": int;")),
    ("unterminated block", "fn main() {"),
    ("unterminated string", 'fn main() { print("'),
]

good = """
fn join(parts: string[], separator: string) -> string {
    let out: string = ""; let i: int = 0;
    while (i < len(parts)) {
        if (i > 0) { out = out + separator; }
        out = out + parts[i]; i = i + 1;
    }
    return out;
}
fn split_limit(text: string, delimiter: string, limit: int) -> string[] {
    let parts: string[] = []; let n: int = len(text); let d: int = len(delimiter);
    if (d == 0) { push(parts, text); return parts; }
    let start: int = 0; let count: int = 0; let i: int = 0;
    while (i + d <= n && (limit <= 0 || count + 1 < limit)) {
        if (substr(text, i, d) == delimiter) {
            push(parts, substr(text, start, i - start));
            i = i + d; start = i; count = count + 1;
        } else { i = i + 1; }
    }
    push(parts, substr(text, start, n - start)); return parts;
}
let flag: bool = !false;
let offset: int = -7;
fn main() -> int {
    if (flag) { let x: int = 42; print(x + offset); }
    { let x: string = "łapka"; print(x); }
    let groups: string[][] = [[], ["tail"]];
    push(groups[0], "ab" + "c");
    print(contains(groups[0], "abc"));
    insert(groups, 1, []);
    print(len(remove(groups, 1)));
    print(pop(groups)[0]);
    print(sum([true, false, true]));
    let ordered: int[] = [4, -2, 4, 0, -9];
    sort(ordered);
    print(ordered[0]); print(ordered[1]); print(ordered[2]);
    print(ordered[3]); print(ordered[4]);
    let flags: bool[] = [true, false, true, false];
    sort(flags);
    print(flags[0]); print(flags[1]); print(flags[2]); print(flags[3]);
    print(false && groups[7][9] == "");
    print(six(1, 2, 3, 4, 5, 6));
    let fields: string[] = split_limit("a,,b,c", ",", 3);
    print(len(fields)); print(fields[0]); print(fields[1]); print(fields[2]);
    print(len(split_limit("paw", "", 0)));
    print(len(split_limit("a,b,c", ",", 0)));
    print("<" + join([], ",") + ">");
    print(join(["", "oak", "paw", ""], "::"));
    print(join(["a", "b", "c"], ""));
    return 0;
}
fn six(a:int,b:int,c:int,d:int,e:int,f:int) -> int {
    return a + b*10 + c*100 + d*1000 + e*10000 + f*100000;
}"""


def check(tmp, compilers):
    src, asm, exe = tmp / "test file.paw", tmp / "a.s", tmp / "prog"
    expected = None
    for compiler in compilers:
        src.write_text(good)
        assert b"usage:" in run(compiler, "-h")
        for args, error in [
            ([], "usage:"), ([src, "-o"], "output path"),
            ([src, "--bad"], "unknown option"), ([src, src], "multiple inputs"),
            ([src, "-o", asm, "-o", asm], "output path"),
            ([src, "-o", src], "must differ"),
        ]:
            run(compiler, *args, error=error)
        assert src.read_text() == good
        if Path("/dev/full").exists():
            run(compiler, src, "-o", "/dev/full", error="cannot write")
        run(compiler, "-o", asm, src)
        data = asm.read_bytes()
        assert data == run(compiler, src)
        if expected is None:
            expected = data
        assert data == expected, "stage 0 and stage 1 disagree"
        run(os.environ.get("CC", "cc"), "-o", exe, asm, "runtime/runtime.c")
        assert run(exe) == "35\nłapka\ntrue\n0\ntail\n2\n-9\n-2\n0\n4\n4\nfalse\nfalse\ntrue\ntrue\nfalse\n654321\n3\na\n\nb,c\n1\n3\n<>\n::oak::paw::\nabc\n".encode()
        for error, source in bad:
            src.write_text(source)
            run(compiler, src, "-o", asm, error=error)
            assert asm.read_bytes() == data, source
        print(f"{Path(compiler).name}: execution, CLI and {len(bad)} rejections passed")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        check(Path(directory), (sys.argv[1], sys.argv[2]))
