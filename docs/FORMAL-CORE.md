# PawLang formal core specification (pilot)

Status: pilot specification from the memory-safety swarm. The DAO
proposal for this work (#871) was still pending votes when this was
written, so nothing here is DAO-approved policy yet. This document is
a specification plus a proof sketch plus executable model tests. It
is **not a machine-checked proof**: no Coq, Lean, Agda or Idris
toolchain was present on the build machine, none was installed for
this pilot, and no theorem in this file has been checked by a proof
assistant. Anyone claiming PawLang is "formally proven memory safe"
on the basis of this file is overstating the evidence. Section 10
lists exactly what is sketched, tested, conjectured and still TODO.

The language, this calculus and the model tests are original
Antler & Paw Labs work. The core below is a small calculus in the
usual textbook style (typing judgements, small-step semantics,
progress and preservation); it does not copy any other language's
specification text or implementation.

## 1. Scope: what the core models, and what it does not

The core, called PawCore here, models the safe subset of PawLang as
implemented in `compiler/pawc.paw` and `runtime/runtime.c` at pilot
base commit `f2841c7`:

- Types `int`, `bool`, `string`, `void`, and arrays `T[]` for
  `T` in {`int`, `bool`, `string`}. Values are one 64-bit word in
  the implementation; `int` is a signed 64-bit integer, `bool` is
  represented as 0 or 1, `string` is a pointer to immutable
  NUL-terminated bytes, an array is a pointer to a heap header
  `{len, cap, data}` whose elements are words.
- `let` bindings, assignment, index assignment, `if`/`else`,
  `while`, `return`, function calls (max 6 arguments), recursion.
- Operators `+ - * / %`, comparisons, `&&`, `||` (short-circuit),
  `!`, unary `-`. `+` on strings concatenates; `==` on strings
  compares contents.
- Builtins `print`, `say`, `task`, `spawn`, `len`, `push`,
  `char_at`, `substr`, `chr`, `int_to_str`, `str_to_int`.
- Aliasing: binding or assigning an array copies the header pointer,
  so two names can denote the same array and `push` through one is
  visible through the other. Strings are immutable, so sharing them
  is unobservable except by identity, which the language cannot test.
- No garbage collector and no `free` in the language: strings and
  arrays are leaked by design. The only reallocation is the array
  backing store inside `push`, and the header pointer held by
  PawLang code never changes, so no PawLang-visible pointer dangles.

Explicitly outside PawCore, and therefore outside every theorem
below until they are modelled or gated:

- Effectful builtins `exec`, `read_file`, `write_file`, `read_line`,
  `read_bytes`, `stdin_eof`, `write_stdout`, `arg`, `arg_count`,
  `getenv`, `exit`. `exec` runs a shell command; that is a
  capability, not a memory-safety question, but it means "safe
  PawLang program" must never be read as "sandboxed program".
- There is no `unsafe` keyword, no raw pointer type, no address-of,
  no manual allocation or freeing in the language today. The unsafe
  boundary is therefore not inside PawLang source; it is the C
  runtime plus the assembly code generator (section 7).
- `spawn` today only prints `[spawn] name` (`paw_spawn` in the
  runtime). It creates no thread, so there is no data race in the
  current implementation because there is no concurrency at all.
  Section 8 states the race-freedom condition a real `spawn` would
  have to satisfy; it is a requirement on future work, not a claim
  about current code beyond "single-threaded, so no races".

Section 5 adds a **proposed** move / borrow extension. It does not
exist in `compiler/pawc.paw` yet. It is specified here so the swarm
can argue about precise rules instead of slogans, and so a future
`free`/drop or real threads have an ownership discipline to rely on.
Current PawLang does not need it for use-after-free freedom, because
nothing is ever freed; it would need it the moment freeing or
sharing mutable state across threads is added.

## 2. Syntax of PawCore

```text
Types      T ::= int | bool | string | void | T[]
                 (array element types restricted to int, bool, string)
Places     x, y, f            (variables, function names)
Exprs      e ::= n | true | false | "s" | x
               | e + e | e - e | e * e | e / e | e % e
               | e == e | e != e | e < e | e <= e | e > e | e >= e
               | e && e | e || e | !e | -e
               | [e, ..., e]            (array literal, may be empty)
               | e[e]                   (index; string index gives int)
               | f(e, ..., e)           (call, at most 6 arguments)
               | len(e) | char_at(e, e) | substr(e, e, e)
               | chr(e) | int_to_str(e) | str_to_int(e)
Stmts      s ::= let x : T = e ; | x = e ; | e[e] = e ;
               | if (e) { s* } else { s* } | while (e) { s* }
               | return e ; | return ; | e ; | push(e, e) ;
               | print(e) ; | say(e) ; | task(e) ; | spawn(e) ;
Program    P ::= (let x : T = c ;)*  (fn f(x : T, ...) -> T { s* })*
                 with a distinguished fn main() -> int
```

Globals take constant initializers only, as in the implementation.
There is no variable shadowing: local names are unique per function.
That restriction is load-bearing for the simple environment model
below and should be kept or explicitly re-modelled if lifted.

Proposed extension syntax (section 5), not parsed today:

```text
               | move x                 (consume an owned place)
               | &x                     (shared borrow)
               | &mut x                 (exclusive borrow)
```

## 3. Values, store and heap

```text
Values     v ::= n                      (int, -2^63 <= n < 2^63)
               | true | false
               | "bytes"                (immutable string value)
               | l                      (array location)
               | unit                   (void)
Store      sigma : Place -> Value       (locals and globals)
Heap       H     : Loc -> Value*        (array contents; append-only
                                         growth via push)
Config     <s, sigma, H>  or  <e, sigma, H>
Outcomes   a value, normal termination, or trap(msg)
```

A trap is a defined, loud failure: message on stderr, exit code 1,
no further execution. Trapping is how PawCore handles out-of-bounds
indexing and division by zero. A trap is not undefined behaviour;
the safety theorem is precisely that safe programs reach only
values, termination or traps, never a stuck or corrupted state.

Store typing: a typing context `Gamma` maps places to types, and a
heap typing `Sigma` maps locations to element types. A store and
heap are well-typed, written `Gamma; Sigma |- sigma; H ok`, when
every place holds a value of its declared type and every heap
location holds values of its element type. Array locations are
typed by `Sigma` because the same location can be reachable from
several places (aliasing), so its element type cannot live in
`Gamma` alone.

## 4. Typing rules

Judgement `Gamma; Sigma |- e : T` reads: under place types `Gamma`
and heap typing `Sigma`, expression `e` has type `T`. Selected
rules; the rest are the obvious ones.

```text
(T-Var)    Gamma(x) = T
           -------------------
           Gamma; Sigma |- x : T

(T-Arith)  Gamma; Sigma |- e1 : int    Gamma; Sigma |- e2 : int
           op in {+, -, *, /, %}
           ------------------------------------------------------
           Gamma; Sigma |- e1 op e2 : int

(T-Concat) Gamma; Sigma |- e1 : string  Gamma; Sigma |- e2 : string
           ---------------------------------------------------------
           Gamma; Sigma |- e1 + e2 : string

(T-Cmp)    Gamma; Sigma |- e1 : T      Gamma; Sigma |- e2 : T
           T in {int, bool, string}    op in {==, !=}
           ------------------------------------------------------
           Gamma; Sigma |- e1 op e2 : bool
           (ordering comparisons additionally require T = int)

(T-Logic)  Gamma; Sigma |- e1 : bool   Gamma; Sigma |- e2 : bool
           ------------------------------------------------------
           Gamma; Sigma |- e1 && e2 : bool     (same for ||, !)

(T-Array)  Gamma; Sigma |- ei : T  for all i
           -----------------------------------
           Gamma; Sigma |- [e1, ..., en] : T[]
           (empty literal [] takes its element type from context)

(T-Index)  Gamma; Sigma |- e1 : T[]     Gamma; Sigma |- e2 : int
           ------------------------------------------------------
           Gamma; Sigma |- e1[e2] : T

(T-StrIdx) Gamma; Sigma |- e1 : string  Gamma; Sigma |- e2 : int
           ------------------------------------------------------
           Gamma; Sigma |- e1[e2] : int     (byte value, as char_at)

(T-Let)    Gamma; Sigma |- e : T
           Gamma, x : T; Sigma |- s* ok
           -----------------------------------
           Gamma; Sigma |- let x : T = e; s* ok

(T-Assign) Gamma(x) = T    Gamma; Sigma |- e : T
           -----------------------------------
           Gamma; Sigma |- x = e; ok

(T-IdxAsg) Gamma; Sigma |- e1 : T[]    Gamma; Sigma |- e2 : int
           Gamma; Sigma |- e3 : T
           -----------------------------------
           Gamma; Sigma |- e1[e2] = e3; ok

(T-If)     Gamma; Sigma |- e : bool
           Gamma; Sigma |- s1* ok    Gamma; Sigma |- s2* ok
           ---------------------------------------------------
           Gamma; Sigma |- if (e) { s1* } else { s2* } ok

(T-While)  Gamma; Sigma |- e : bool    Gamma; Sigma |- s* ok
           ---------------------------------------------------
           Gamma; Sigma |- while (e) { s* } ok

(T-Call)   f declared fn f(T1, ..., Tn) -> T,  n <= 6
           Gamma; Sigma |- ei : Ti  for all i
           ---------------------------------------------------
           Gamma; Sigma |- f(e1, ..., en) : T

(T-Push)   Gamma; Sigma |- e1 : T[]    Gamma; Sigma |- e2 : T
           ---------------------------------------------------
           Gamma; Sigma |- push(e1, e2); ok

(T-Return) inside fn f(...) -> T:  Gamma; Sigma |- e : T
           ---------------------------------------------------
           Gamma; Sigma |- return e; ok
```

Important honesty note: the current compiler does **not** enforce
these rules. `expr_type` in `compiler/pawc.paw` infers a type code
only to pick print/index/concat code paths; it never rejects a
mismatch. Verified at pilot base: `let x: int = "hi"; print(x);`
compiles and prints the string pointer as an integer, and calling a
1-parameter function with 3 arguments compiles and runs. So today
the typing rules are a specification of the intended safe subset,
not a property of accepted programs. Until a checker enforces them,
the theorem in section 8 applies to programs that satisfy the
rules, which the compiler does not yet guarantee. Enforcing
T-Let/T-Assign/T-Call arity and argument types is the single
highest-value follow-up this spec implies.

## 5. Proposed ownership extension: move, shared and mut borrows

Motivation: the current leak-everything design is memory-safe
against use-after-free only because it never frees. That is fine
for short-lived agent tools and bad for long-running ones. If
PawLang grows drop/free, scoped arenas, or real threads behind
`spawn`, it needs an ownership discipline first. This section is
that discipline, in miniature. It is a proposal; the compiler
accepts none of this syntax today, and current aliasing programs
(for example `let ys: int[] = xs; push(ys, 1);` then reading `xs`)
would need `&mut xs` or a move under these rules.

Ownership kinds:

- `int` and `bool` are Copy: using them never consumes the place.
- `string` and `T[]` are owned (affine): each owned value has
  exactly one owning place. `move x` transfers ownership and marks
  `x` moved; using a moved place is a type error. Assignment of an
  owned value is a move, not a copy, unless written `&x` / `&mut x`.
- A shared borrow `&x` is a read-only view. Many shared borrows of
  one place may coexist. While any shared borrow is live, the owner
  may be read but not written, moved or mutably borrowed.
- A mut borrow `&mut x` is an exclusive view: reads, writes,
  index assignment and `push` through it are allowed. While it is
  live, no other borrow of `x` may exist and `x` itself may not be
  used directly.
- Borrows are lexical and second-class in this core: a borrow lives
  until the end of its enclosing block, cannot be stored in an
  array or global, cannot be returned, and cannot outlive its
  owner. This is deliberately weaker than a full lifetime system;
  it is the smallest discipline that makes drop and thread sharing
  sound, and it keeps the proof obligations in section 10 small.

Place states and the checker transition rules (executable form in
`tests/formal_model_test.py`, class `BorrowChecker`):

```text
State(x) ::= owned | moved | shared(n) with n >= 1 | mut

move y <- x     requires State(x) = owned, State(y) = owned
                then State(x) := moved, State(y) := owned
borrow &x       requires State(x) in {owned, shared(n)}
                then State(x) := shared(n + 1)
borrow &mut x   requires State(x) = owned
                then State(x) := mut
use x (read)    requires State(x) in {owned, shared(n)}
use x (write)   requires State(x) = owned
use &x (write)  always rejected
use &mut x      allowed while that borrow is live
end of scope    each live borrow is released: shared(n) -> shared(n-1)
                or owned; mut -> owned. Owner drop/free is allowed
                only in state owned with no live borrows.
```

Typing judgement extension: `Gamma; Sigma; Delta |- e : T`, where
`Delta` records place states. The rules above are the state
transitions; an expression or statement is well-typed only if every
transition it performs is permitted. Because borrows cannot escape
their block, `Delta` at block exit must equal `Delta` at block
entry except for moves of places declared inside the block, which
is what makes the discipline compositional.

## 6. Operational semantics (sketch)

Small-step, left-to-right evaluation, call-by-value. `->` is one
step; `trap` is a terminal outcome, not a stuck state.

```text
(E-Arith)  n1 op n2 = n (64-bit wraparound for +, -, *)
           -----------------------------------------------
           <n1 op n2, sigma, H> -> <n, sigma, H>
           Division and modulo truncate toward zero; a zero
           divisor, and INT_MIN / -1, step to trap, never to a
           hardware fault. (Implementation gap: section 11.)

(E-Concat) <"a" + "b", sigma, H> -> <"ab", sigma, H>
           (fresh immutable string; inputs unchanged)

(E-Array)  l not in dom(H)
           ------------------------------------------------
           <[v1, ..., vn], sigma, H> ->
             <l, sigma, H[l |-> v1 ... vn]>

(E-Index)  sigma/H give e1 -> l, e2 -> i, H(l) = v0 ... v(n-1)
           0 <= i < n
           ------------------------------------------------
           <e1[e2], sigma, H> -> <vi, sigma, H>
           If i < 0 or i >= n: step to trap("index out of bounds").
           There is no rule that reads outside H(l).

(E-Push)   e1 -> l, e2 -> v
           ------------------------------------------------
           <push(e1, e2);, sigma, H> -> <skip, sigma, H[l |-> H(l) v]>
           The location l is unchanged, so every alias observes
           the new element. Capacity and reallocation are
           implementation details below this abstraction.

(E-Let)    <let x : T = e; s, sigma, H> evaluates e to v, then
           continues as s with sigma[x |-> v].
(E-Assign) <x = e;, sigma, H> evaluates e to v, then sigma[x |-> v].
(E-If)     condition true/false selects the branch; the condition
           must be a bool value (canonical forms, section 9).
(E-While)  unfolds to if (e) { s; while (e) { s } } else { skip }.
(E-Call)   arguments evaluate left to right to values, a fresh
           store binds parameters, the body runs, return v yields
           v to the caller. Recursion is ordinary re-entry with a
           fresh store; globals are shared through sigma.
(E-Spawn)  <spawn("name");, sigma, H> -> <skip, sigma, H> with the
           observable print. No new thread, no shared-state access.
           A future threaded spawn must additionally satisfy the
           condition in section 8 before it may replace this rule.
```

Heap monotonicity: no rule removes a location from `H` or shrinks
an array. Combined with E-Index, that is the whole reason the
current design has no use-after-free and no out-of-bounds read in
the model: locations, once created, stay live and keep their
element type forever.

## 7. The unsafe boundary and trusted computing base

PawLang source has no unsafe construct, so the boundary is the
implementation itself. The theorem in section 8 is conditional on
these runtime/codegen axioms; each is an obligation to verify in C
and assembly, not something this document proves:

- A1. Every allocation either returns storage of at least the
  requested size or traps. No NULL dereference, no size-overflow
  wraparound in `len + 1`, `cap * sizeof(long)` or concat sizes.
- A2. `paw_array_get` / `paw_array_set` check `0 <= i < len` before
  touching `data`, and trap otherwise. Same for string indexing
  once `char_at` traps instead of returning 0 (section 11).
- A3. `push` growth preserves `len <= cap`, copies all live
  elements, and updates the header before any PawLang code can
  observe the array again. The header address never changes.
- A4. Strings handed to PawLang are NUL-terminated, immutable, and
  never freed while reachable. `chr(0)` and embedded NULs from
  `read_bytes` are a known modelling gap: C string functions stop
  at the first NUL, so PawCore strings should be read as byte
  strings without interior NUL until the runtime is length-based.
- A5. Code generation preserves the calling convention it emits:
  arguments in the six registers in order, stack alignment at
  calls, locals at fixed frame offsets, no local slot read before
  it is written on any path the checker accepts.
- A6. Effectful builtins are capabilities outside the theorem.
  `exec` in particular must be treated as fully unsafe-equivalent
  for sandboxing purposes, even though it is memory-safe in the
  narrow sense if A1-A5 hold for its argument string.

If a future `unsafe` block is ever added, it must be the only place
allowed to break A1-A5, it must be syntactically marked, and the
theorem must be restated as: safe code is memory-safe provided
every unsafe block upholds the invariants of sections 3 and 5.
That restatement is standard, but it is future work, not a claim
about the current language, which has no such block.

## 8. Memory-safety theorem (statement)

Theorem (PawCore safety, conditional). Let `P` be a PawCore program
such that:

1. `P` is well-typed under the rules of section 4, and, if it uses
   the proposed extension, under section 5 as well;
2. `P` uses no effectful builtin from section 1 except through the
   capability boundary of section 7;
3. the runtime and code generator satisfy axioms A1-A5.

Then every execution of `P` either diverges, terminates with an
`int` exit value, or traps with a defined message, and in all cases:

- (Progress) No reachable configuration is stuck: it is a value, a
  trap, or it can take a step.
- (Preservation) Every step preserves well-typedness of the store
  and heap: `Gamma; Sigma |- sigma; H ok` is invariant, with
  `Sigma` only extended by fresh locations.
- (No out-of-bounds access) Every array or string read or write is
  within the bounds of a live heap object, or the execution traps
  before the access. No execution reads or writes outside an
  allocated object.
- (No use-after-free, no double-free) Every location dereferenced
  is live. In current PawLang this holds trivially because nothing
  is freed; under the section 5 extension with drop, it holds
  because drop requires state `owned` with no live borrows and a
  moved place cannot be used or dropped again.
- (No type confusion) A value read from a place or array element
  always has the type declared for that place or element type; in
  particular a string or array pointer is never observed as an
  `int` by well-typed code. (The compiler does not enforce this
  yet: section 4 honesty note, section 11.)
- (Race freedom) Current `spawn` creates no thread, so executions
  are single-threaded and race-free vacuously. Requirement on any
  future threaded `spawn`: the spawned body may capture only Copy
  values, moved owned values, or shared borrows of immutable data;
  a mut borrow or an aliased array may not be shared between
  threads without synchronisation. Under that requirement plus
  section 5 exclusivity, no two threads can hold conflicting
  accesses to one place, which is the race-freedom argument. This
  part is a design requirement, not a proved property of code
  that exists.

This is a theorem statement with a proof sketch (section 9). It is
not machine-checked, and conditions 1 and 3 are not currently
discharged by the implementation (no type checker; runtime axioms
audited by eye and by tests, not proved).

## 9. Proof sketch

The sketch follows the standard progress-and-preservation structure.
Each lemma is stated so it can be turned into a proof-assistant
obligation later; none has been formalised yet.

- Canonical forms. A closed value of type `int` is an integer
  literal, of type `bool` is `true`/`false`, of type `string` is a
  string literal, of type `T[]` is a location `l` with
  `Sigma(l) = T`. Immediate from the value grammar and store
  typing.
- Progress, by induction on the typing derivation. The interesting
  cases: E-Index, where canonical forms give a location and an
  integer, and either the index is in bounds (step) or it is not
  (trap rule applies, so not stuck); arithmetic, where a zero
  divisor steps to trap; calls, where arity and argument types
  from T-Call match the declaration, so parameter binding cannot
  fail. Short-circuit `&&`/`||` only evaluate the right operand
  when needed, which the induction hypothesis covers.
- Preservation, by induction on the step relation, using
  substitution for `let` and call parameter binding (values
  substituted for places keep their types by T-Let/T-Call) and
  heap extension for E-Array/E-Push (fresh location gets its
  element type in `Sigma`; existing locations keep theirs, which
  is where aliasing is handled: all aliases share one `Sigma`
  entry, so a push through one alias preserves typing for all).
- No out-of-bounds and no use-after-free are corollaries, not
  separate inductions: the only rules that touch `H(l)` are
  E-Index, index assignment and E-Push; each requires `l` in
  `dom(H)` (guaranteed by preservation plus heap monotonicity,
  since locations are never removed) and E-Index additionally
  checks bounds before reading, trapping otherwise.
- Borrow exclusivity invariant (extension only): in every reachable
  `Delta`, a place is in at most one of {shared(n) with n >= 1,
  mut, moved-with-live-borrows}, and a moved place has no live
  borrows. Each transition in section 5 preserves this by
  inspection of its preconditions; block exit releases exactly the
  borrows created inside the block because borrows cannot escape.
  Use-after-move is excluded statically: T-Var under the extension
  requires the place not be in state `moved`.
- Race freedom (future threaded spawn): two conflicting accesses
  to one place would require either two mut borrows, or a mut
  borrow plus a shared borrow or direct use, in two threads.
  Exclusivity forbids each combination within one `Delta`; the
  capture restriction in section 8 ensures the two threads'
  `Delta`s cannot both contain a conflicting claim on one place.

Where the sketch is weakest, honestly: function calls and recursion
need a step-indexed or coinductive treatment to avoid circularity
in preservation for recursive definitions; globals with constant
initializers need an initial-store typing argument; and the whole
sketch is about PawCore, not about the assembly `pawc.paw` emits.
The refinement from PawCore steps to x86-64 execution is a separate,
much larger obligation (section 10) that this pilot does not
attempt.

## 10. Proof obligations: status

| Obligation | Status |
|---|---|
| PawCore syntax, typing, semantics written down | Done, this file |
| Progress and preservation | Proof sketch only (section 9), not machine-checked |
| No OOB / no UAF in PawCore | Corollary of the sketch; model-tested |
| Borrow exclusivity (proposed extension) | Invariant argued; checker model-tested |
| Race freedom | Vacuous today (no threads); requirement stated for future spawn |
| Type checker enforcing section 4 in `pawc.paw` | TODO, does not exist; mismatches compile today |
| Borrow/move checker in `pawc.paw` | TODO, syntax does not exist yet |
| Runtime axioms A1-A4 verified in C | Audited by eye; parallel swarm slice hardening bounds and allocation checks; not proved |
| Codegen axiom A5 / refinement to x86-64 | TODO, untouched by this pilot; fixed-point self-hosting test is evidence of determinism, not correctness |
| Machine-checked formalisation (Lean/Coq/Agda) | TODO; no toolchain present, none installed for the pilot |
| Differential testing model vs real compiler | Done for a subset, counts in section 12 |

Conjectured but not established: that lexical second-class borrows
are expressive enough for real PawLang programs (the compiler
itself uses heavy array aliasing through globals, which the
extension would need to accommodate or exempt); that wrapping
64-bit arithmetic plus trapping division is the semantics users
want; that string-as-C-string is acceptable until a length-based
string representation lands.

## 11. Known gaps between PawCore and the current implementation

Verified by running the bootstrap compiler at pilot base
`f2841c7`, unless noted as read from source:

1. No type enforcement. `let x: int = "hi"; print(x);` compiles and
   prints the pointer as an integer. Arity is unchecked: a
   1-parameter function called with 3 arguments compiles and runs.
   PawCore T-Let/T-Call forbid both. This is the biggest gap:
   without a checker, "well-typed" is a property of the
   programmer's discipline, not of accepted programs.
2. Division by zero is a hardware fault today: `print(1/0);` dies
   with SIGFPE (exit 136), not a defined trap. PawCore requires a
   trap. Same for `INT_MIN / -1`. Fix is a divisor check in codegen
   or a runtime helper; not done in this slice.
3. Uninitialized locals. `let x: int;` is accepted; the slot is
   whatever the frame contains (observed 0, not guaranteed).
   PawCore requires an initializer. Globals without initializer
   are zero/NULL, and the runtime NULL-checks strings in most
   places, which is why `let s: string; print(s);` prints empty.
4. `char_at` out of bounds returned 0 and `substr` clamped all
   ranges at pilot base. PawCore specifies trap for `char_at` and
   for negative or past-end `substr` start, with length clamping
   retained for slicing. A parallel swarm slice is changing the
   runtime in this direction; check `runtime/runtime.c` for the
   current behaviour before relying on either.
5. Allocation failure and size overflow were unchecked at pilot
   base (raw `malloc`/`realloc` results dereferenced). Axiom A1
   requires checked allocation; same parallel slice as item 4.
6. `bool` is any nonzero word at runtime; only well-typed code
   (comparisons, logic operators) produces canonical 0/1. Related
   to gap 1.
7. Array element type confusion is possible through gap 1 (store a
   string into an `int[]` via a mistyped alias) and through the
   empty literal `[]`, whose element type is inferred from first
   use by `expr_type` heuristics rather than a checker.
8. Interior NUL bytes truncate strings in C runtime functions
   (axiom A4 gap). `chr(0)` produces an empty-looking string.
9. Stack depth: unbounded recursion overflows the machine stack
   with a segfault, not a trap. PawCore progress assumes an
   unbounded call stack; a real guarantee needs a depth check or
   an explicit resource bound in the theorem.
10. `exec`, file I/O and `getenv` are unmodelled capabilities
    (section 7, A6). Memory safety of their arguments still relies
    on A1-A5.

None of these gaps is hidden by the theorem statement: each one is
a place where condition 1 or 3 of section 8 currently fails, which
is exactly why the theorem is stated conditionally.

## 12. Executable evidence in this pilot

`tests/formal_model_test.py` is an original executable model of
this specification. It is evidence about the specification's
self-consistency and about agreement with the real compiler on a
subset; it is not a proof, and passing it does not discharge any
obligation marked TODO above.

```sh
python3 tests/formal_model_test.py
```

What it checks, with the counts from the pilot run (seed fixed, so
the counts are reproducible):

- PawCore model: 1500 seeded random well-typed programs over ints,
  strings and aliased heap arrays, 102853 model steps, 187564
  invariant checks (declared tag matches stored value, every
  reachable array location live, heap elements well-tagged), 6919
  defined traps (out-of-bounds index, division by zero) taken
  instead of any out-of-bounds access.
- Borrow checker (proposed extension): 5019 accepted and 10981
  rejected operations across generated sequences with the
  exclusivity invariant asserted after every operation, and 8/8
  hand-written illegal programs rejected (use after move, double
  mut borrow, shared plus mut in both orders, move while borrowed,
  write through shared borrow, direct use while mut-borrowed,
  borrow of a moved place), plus one hand-written legal program
  accepted.
- Differential: 240 generated checks (arithmetic including
  truncating division and modulo, array push/index, aliasing
  visibility, string concat, in-bounds `char_at`, `substr` length
  clamping, bool comparison) compiled with the real bootstrap
  compiler and runtime, output matched the model exactly; 8/8
  out-of-bounds read/write programs trapped with a bounds message
  and nonzero exit instead of reading or writing out of bounds.

Deliberately not tested differentially, because the implementation
does not match the spec yet: type-mismatch rejection, arity
rejection, division-by-zero trap, use-after-move (no such syntax).
Those are the follow-up slices this spec exists to define.

## 13. Path to a real machine-checked proof

In dependency order, smallest first:

1. Enforce section 4 in `compiler/pawc.paw` (type and arity
   checker) and make division trap. Until then the theorem's
   condition 1 is aspirational.
2. Pick a proof assistant already available in the Nix environment
   or add one deliberately (Lean 4 or Coq are the usual choices;
   this pilot installed nothing). Formalise PawCore syntax, typing
   and small-step semantics; prove progress and preservation.
   Expect the recursion/global-store treatment to be the fiddly
   part, not the array bounds case.
3. Formalise the section 5 checker and prove exclusivity and
   no-use-after-move against the same semantics, before adding
   drop/free or threaded `spawn` to the language.
4. Only then consider the refinement to the C runtime and x86-64
   codegen. That is the largest obligation by far and may be
   better approached with verified-runtime-axiom audits plus
   differential fuzzing than with a full compiler-correctness
   proof. Either way, it must not be claimed before it is done.
