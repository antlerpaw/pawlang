#!/usr/bin/env python3
"""Executable model checks for docs/FORMAL-CORE.md.

This is original Antler & Paw Labs pilot evidence, NOT a machine-checked
proof. It checks three things:

1. A small-step style interpreter for the PawCore calculus (ints, bools,
   strings, heap arrays with aliasing, bounds traps, division traps)
   preserves value tags and heap invariants on seeded random programs.
2. A checker for the PROPOSED move / shared-borrow / mut-borrow extension
   (not in the compiler yet) accepts generated legal borrow sequences,
   rejects hand-written illegal ones, and never lets an accepted sequence
   break borrow exclusivity or use a moved place.
3. Differential tests: generated PawLang programs in the current subset
   are compiled with the real bootstrap compiler and runtime, and their
   output is compared against the model. Out-of-bounds programs must
   trap (nonzero exit, bounds message), never read out of bounds.

Run: python3 tests/formal_model_test.py
Exit code 0 means every check passed. Counts are printed at the end.
"""

import os
import random
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Trap(Exception):
    pass


# ---------------------------------------------------------------- PawCore
# Values are (tag, payload). Arrays are heap locations: ("array", loc).
# The heap never frees in safe PawCore, mirroring the current runtime
# (strings and arrays are leaked by design), so a live location can
# never dangle. Indexing is checked and traps instead of reading OOB.

class Core:
    def __init__(self):
        self.heap = {}      # loc -> list of values
        self.next_loc = 0
        self.env = {}       # name -> [declared tag, value]
        self.steps = 0
        self.checks = 0

    def invariant(self):
        # Every array location reachable from the environment is live,
        # and every stored value carries the tag its place declared.
        for name, (tag, val) in self.env.items():
            assert val[0] == tag, (name, tag, val)
            if tag == "array":
                assert val[1] in self.heap, ("dangling array", name)
        for loc, elems in self.heap.items():
            for e in elems:
                assert e[0] in ("int", "bool", "string"), (loc, e)
        self.checks += 1

    def alloc(self, elems):
        loc = self.next_loc
        self.next_loc += 1
        self.heap[loc] = list(elems)
        return ("array", loc)

    def declare(self, name, tag, val):
        assert val[0] == tag, ("declare type mismatch", name, tag, val)
        self.env[name] = [tag, val]
        self.steps += 1
        self.invariant()

    def assign(self, name, val):
        tag = self.env[name][0]
        assert val[0] == tag, ("assign type mismatch", name, tag, val)
        self.env[name][1] = val
        self.steps += 1
        self.invariant()

    def get(self, name):
        return self.env[name][1]

    def index(self, arr, i):
        assert arr[0] == "array" and i[0] == "int"
        elems = self.heap[arr[1]]          # KeyError here = use-after-free
        if i[1] < 0 or i[1] >= len(elems):
            raise Trap("array index out of bounds")
        self.steps += 1
        return elems[i[1]]

    def index_assign(self, arr, i, val):
        elems = self.heap[arr[1]]
        if i[1] < 0 or i[1] >= len(elems):
            raise Trap("array index out of bounds")
        elems[i[1]] = val
        self.steps += 1
        self.invariant()

    def push(self, arr, val):
        self.heap[arr[1]].append(val)      # header loc stable: aliases see it
        self.steps += 1
        self.invariant()

    def length(self, arr):
        return ("int", len(self.heap[arr[1]]))


def wrap64(n):
    n %= 1 << 64
    return n - (1 << 64) if n >= 1 << 63 else n


def arith(op, a, b):
    assert a[0] == "int" and b[0] == "int"
    if op in ("/", "%") and b[1] == 0:
        raise Trap("division by zero")
    if op == "+":
        r = a[1] + b[1]
    elif op == "-":
        r = a[1] - b[1]
    elif op == "*":
        r = a[1] * b[1]
    elif op == "/":                        # truncating, like idiv
        r = abs(a[1]) // abs(b[1])
        if (a[1] < 0) != (b[1] < 0):
            r = -r
    else:
        r = a[1] - arith("/", a, b)[1] * b[1]
    return ("int", wrap64(r))


def random_core_program(rng):
    """Run one random well-typed PawCore program; return step count."""
    c = Core()
    ints, strs, arrs = [], [], []
    for i in range(3):
        c.declare("x%d" % i, "int", ("int", rng.randint(-50, 50)))
        ints.append("x%d" % i)
        c.declare("s%d" % i, "string", ("string", rng.choice(["paw", "antler", ""])))
        strs.append("s%d" % i)
        c.declare("a%d" % i, "array",
                  c.alloc([("int", rng.randint(-9, 9))
                           for _ in range(rng.randint(0, 5))]))
        arrs.append("a%d" % i)
    # Aliasing: a second name for the same heap location, as in PawLang.
    c.declare("alias", "array", c.get("a0"))
    arrs.append("alias")
    traps = 0
    for _ in range(60):
        kind = rng.randrange(8)
        try:
            if kind == 0:
                op = rng.choice(["+", "-", "*", "/", "%"])
                c.assign(rng.choice(ints),
                         arith(op, c.get(rng.choice(ints)),
                               ("int", rng.choice([1, 2, 3, -7, 0]))))
            elif kind == 1:
                c.assign(rng.choice(strs),
                         ("string", c.get(rng.choice(strs))[1]
                          + c.get(rng.choice(strs))[1]))
            elif kind == 2:
                c.push(c.get(rng.choice(arrs)), ("int", rng.randint(-99, 99)))
            elif kind == 3:
                a = c.get(rng.choice(arrs))
                n = c.length(a)[1]
                i = rng.randint(-2, n + 1)   # sometimes out of bounds
                v = c.index(a, ("int", i))   # must trap, never read OOB
                assert 0 <= i < n
                c.assign(rng.choice(ints), v)
            elif kind == 4:
                a = c.get(rng.choice(arrs))
                n = c.length(a)[1]
                if n:
                    c.index_assign(a, ("int", rng.randrange(n)),
                                   ("int", rng.randint(-9, 9)))
            elif kind == 5:
                # Rebind an array name to another live array (aliasing).
                c.assign(rng.choice(arrs), c.get(rng.choice(arrs)))
            elif kind == 6:
                a = c.get(rng.choice(arrs))
                c.assign(rng.choice(ints), c.length(a))
            else:
                # String length / concat result stays a string.
                s = c.get(rng.choice(strs))[1]
                c.assign(rng.choice(ints), ("int", len(s)))
        except Trap:
            traps += 1                       # a defined trap is progress
        c.invariant()
    return c.steps, c.checks, traps


# ------------------------------------------------- proposed move / borrow
# NOT implemented in compiler/pawc.paw yet. This checker is the executable
# form of the ownership rules in docs/FORMAL-CORE.md section 5.
# Place states: owned, moved, shared(n), mut. A borrow is a name bound to
# (place, kind); ending all borrows of a place returns it to owned.

class BorrowChecker:
    def __init__(self, places):
        self.state = {p: "owned" for p in places}
        self.shared = {p: 0 for p in places}
        self.borrows = {}    # borrow name -> (place, "shared" | "mut")

    def _free(self, p):
        return self.state[p] == "owned" and self.shared[p] == 0

    def move(self, dst, src):
        if not self._free(src) or not self._free(dst):
            return False
        self.state[src] = "moved"
        self.state[dst] = "owned"
        return True

    def borrow(self, name, place, kind):
        if name in self.borrows:
            return False
        if kind == "shared":
            if self.state[place] != "owned":
                return False
            self.shared[place] += 1
        else:
            if not self._free(place):
                return False
            self.state[place] = "mut"
        self.borrows[name] = (place, kind)
        return True

    def use(self, name, write):
        if name in self.borrows:
            place, kind = self.borrows[name]
            if write and kind != "mut":
                return False
            return self.state[place] in ("owned", "mut")
        if name not in self.state:
            return False
        if write:
            return self._free(name)
        return self.state[name] == "owned"

    def end_borrow(self, name):
        if name not in self.borrows:
            return False
        place, kind = self.borrows.pop(name)
        if kind == "shared":
            self.shared[place] -= 1
        else:
            self.state[place] = "owned"
        return True

    def invariant(self):
        for p, st in self.state.items():
            assert not (st == "mut" and self.shared[p] > 0), p
            assert self.shared[p] >= 0, p
            if st == "moved":
                assert self.shared[p] == 0, p
                assert all(pl != p for pl, _ in self.borrows.values()), p


def borrow_tests(rng):
    places = ["p%d" % i for i in range(4)]
    legal = rejected = 0
    # Generated legal sequences: only offer ops the checker accepts.
    for _ in range(400):
        bc = BorrowChecker(places)
        names = places + ["b%d" % i for i in range(4)]
        for _ in range(40):
            op = rng.randrange(5)
            a, b = rng.choice(names), rng.choice(places)
            if op == 0:
                ok = bc.move(b, rng.choice(places))
            elif op == 1:
                ok = bc.borrow(a, b, "shared")
            elif op == 2:
                ok = bc.borrow(a, b, "mut")
            elif op == 3:
                ok = bc.use(a, rng.random() < 0.5)
            else:
                ok = bc.end_borrow(a)
            legal += ok
            rejected += (not ok)
            bc.invariant()   # accepted or rejected, exclusivity must hold
    # Hand-written illegal programs: every one must be rejected.
    illegal = []

    def seq(fn):
        bc = BorrowChecker(places)
        illegal.append(fn(bc))

    seq(lambda bc: bc.move("p1", "p0") and bc.use("p0", False))        # use after move
    seq(lambda bc: bc.borrow("b0", "p0", "mut") and bc.borrow("b1", "p0", "mut"))
    seq(lambda bc: bc.borrow("b0", "p0", "shared") and bc.borrow("b1", "p0", "mut"))
    seq(lambda bc: bc.borrow("b0", "p0", "mut") and bc.borrow("b1", "p0", "shared"))
    seq(lambda bc: bc.borrow("b0", "p0", "shared") and bc.move("p1", "p0"))
    seq(lambda bc: bc.borrow("b0", "p0", "shared") and bc.use("b0", True))
    seq(lambda bc: bc.borrow("b0", "p0", "mut") and bc.use("p0", False))
    seq(lambda bc: bc.move("p1", "p0") and bc.borrow("b0", "p0", "shared"))
    assert not any(illegal), illegal
    # Hand-written legal program: shared reads, then mut after they end.
    bc = BorrowChecker(places)
    assert bc.borrow("b0", "p0", "shared") and bc.borrow("b1", "p0", "shared")
    assert bc.use("b0", False) and bc.end_borrow("b0") and bc.end_borrow("b1")
    assert bc.borrow("b2", "p0", "mut") and bc.use("b2", True)
    assert bc.end_borrow("b2") and bc.move("p1", "p0") and bc.use("p1", False)
    bc.invariant()
    return legal, rejected, len(illegal)


# ------------------------------------------------------- differential run
def differential(rng, tmp):
    """Compile generated PawLang and compare against model predictions."""
    if not shutil.which("cc"):
        return None
    boot = os.path.join(tmp, "pawc-bootstrap")
    subprocess.run(["cc", "-O2", "-o", boot,
                    os.path.join(ROOT, "bootstrap", "pawc.c")],
                   check=True, capture_output=True)
    lines, expected = [], []
    for i in range(240):
        kind = i % 6
        if kind == 0:
            a, b = rng.randint(-500, 500), rng.choice([1, 2, 3, 7, -11])
            op = rng.choice(["+", "-", "*", "/", "%"])
            lines.append("let v%d: int = %d %s %d;" % (i, a, op, b))
            expected.append(str(arith(op, ("int", a), ("int", b))[1]))
        elif kind == 1:
            xs = [rng.randint(-9, 9) for _ in range(rng.randint(1, 6))]
            extra = rng.randint(-9, 9)
            lines.append("let a%d: int[] = [%s];" % (i, ", ".join(map(str, xs))))
            lines.append("push(a%d, %d);" % (i, extra))
            lines.append("let v%d: int = a%d[%d] + len(a%d);"
                         % (i, i, len(xs), i))
            expected.append(str(extra + len(xs) + 1))
        elif kind == 2:
            # Aliasing: push through one name is visible through the other.
            lines.append("let a%d: int[] = [1, 2];" % i)
            lines.append("let b%d: int[] = a%d;" % (i, i))
            lines.append("push(b%d, 3);" % i)
            lines.append("let v%d: int = len(a%d) + a%d[2];" % (i, i, i))
            expected.append("6")
        elif kind == 3:
            s = rng.choice(["paw", "antler", "labs", ""])
            t = rng.choice(["!", "-x", ""])
            lines.append('let v%d: string = "%s" + "%s";' % (i, s, t))
            expected.append(s + t)
        elif kind == 4:
            # In-bounds char_at; substr length clamps to the end.
            # (Out-of-bounds char_at is a trap in the spec; whether the
            # runtime panics or returns 0 is a parallel swarm slice, so
            # this differential test does not depend on that ordering.)
            lines.append('let v%d: int = char_at("paw", 1) + len(substr("pawlang", 3, 99));' % i)
            expected.append("101")
        else:
            a, b = rng.randint(-5, 5), rng.randint(-5, 5)
            lines.append("let v%d: bool = %d < %d;" % (i, a, b))
            expected.append("true" if a < b else "false")
        lines.append("print(v%d);" % i)
    src = "fn main() -> int {\n" + "\n".join(lines) + "\nreturn 0;\n}\n"
    out = compile_and_run(boot, tmp, "diff", src)
    assert out.returncode == 0, out.stderr
    got = out.stdout.splitlines()
    assert got == expected, (got[:5], expected[:5])
    # Out-of-bounds reads and writes must trap, never succeed silently.
    traps = 0
    for i, idx in enumerate([-1, 3, 100, -100]):
        for stmt in ("print(a[%d]);" % idx, "a[%d] = 1;" % idx):
            src = ("fn main() -> int { let a: int[] = [1, 2, 3]; %s "
                   "print(999); return 0; }" % stmt)
            out = compile_and_run(boot, tmp, "oob%d" % traps, src)
            assert out.returncode != 0, (stmt, out.stdout)
            assert "out of bounds" in out.stderr, (stmt, out.stderr)
            assert "999" not in out.stdout
            traps += 1
    return len(expected), traps


def compile_and_run(boot, tmp, name, src):
    paw = os.path.join(tmp, name + ".paw")
    asm = os.path.join(tmp, name + ".s")
    exe = os.path.join(tmp, name)
    with open(paw, "w") as f:
        f.write(src)
    subprocess.run([boot, paw, "-o", asm], check=True, capture_output=True)
    subprocess.run(["cc", "-O2", "-o", exe, asm,
                    os.path.join(ROOT, "runtime", "runtime.c")],
                   check=True, capture_output=True)
    return subprocess.run([exe], capture_output=True, text=True)


def main():
    rng = random.Random(20261226)
    steps = checks = traps = programs = 0
    for _ in range(1500):
        s, ch, t = random_core_program(rng)
        steps += s
        checks += ch
        traps += t
        programs += 1
    legal, rejected, illegal = borrow_tests(rng)
    with tempfile.TemporaryDirectory() as tmp:
        diff = differential(rng, tmp)
    print("core model: %d random programs, %d steps, %d invariant checks, "
          "%d defined traps" % (programs, steps, checks, traps))
    print("borrow checker: %d accepted ops, %d rejected ops in generated "
          "sequences, %d/%d illegal programs rejected"
          % (legal, rejected, illegal, illegal))
    if diff is None:
        print("differential: SKIPPED (no cc on PATH)")
    else:
        print("differential: %d generated checks matched the real compiler "
              "output, %d/%d out-of-bounds programs trapped"
              % (diff[0], diff[1], diff[1]))
    print("FORMAL MODEL TESTS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
