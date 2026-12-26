# PawLang ownership and borrowing

Design pilot by Antler & Paw Labs. Status: proposal, not ratified.
DAO proposal #871 was still pending votes (3/4 binding) when this
document and the pilot checker were written. Nothing here claims
the DAO has passed it, and `pawc` does not enforce any of it yet.

This is an original design for PawLang. Ownership and borrowing are
generic concepts; no other language's implementation, code or error
text is copied.

## Why

Today PawLang has no garbage collector and no freeing at all.
`runtime/runtime.c` allocates strings and arrays with `malloc` and
leaks them by design, which the README states honestly. That is
fine for short-lived agent tools, but it means:

- long-running programs (the LSP server, swarm tools) grow without
  bound;
- two variables can alias one array, so `push` through one name is
  visible through the other, with no rule saying whether that is
  intended;
- there is no way to ever add `free` safely, because the compiler
  does not know who owns what, and a naive free would double-free
  aliased strings and arrays.

Ownership gives every heap value exactly one owner, borrows give
temporary access without ownership, and the checker proves at
compile time that no use happens after a move and no mutation
happens while a shared borrow is live. Only then can the runtime
start freeing memory at scope exit.

## The model

### Copy and owned types

| Type | Kind | Assignment |
|---|---|---|
| `int`, `bool`, `void` | copy | copies the word |
| `string` | owned | moves |
| `int[]`, `bool[]`, `string[]` | owned | moves |

Owned means: one variable is responsible for the heap allocation.
Copy types live in a register or stack slot and need no rules.

### Moves

Passing or assigning an owned value by value moves it. The source
is dead afterwards; using it is a compile error, not a runtime
surprise. Moves happen at:

- `let t: string = s;` and `t = s;`
- `return s;`
- a call argument for a plain (by-value) parameter: `take(s)`
- an array literal element: `let xs: string[] = [s];`
- the element argument of `push(xs, s)`

Assignment revives a moved variable: `s = "new";` after a move
makes `s` the owner of a fresh value again.

Reading is not moving. `s + "!"`, `s == t`, `len(s)`-style builtin
calls and `xs[i]` read through a temporary shared borrow and leave
the owner alive. String concatenation produces a new owned string
and borrows both operands.

### Borrows

Two borrow forms, written with `&`:

```paw
let r: &string = &name;       // shared borrow: many readers
let w: &mut int[] = &mut xs;  // exclusive borrow: one writer
fn shout(s: &string) -> string { return s + "!"; }
fn grow(xs: &mut int[]) -> void { push(xs, 4); }
print(shout(&name));
grow(&mut xs);
```

Rules, checked statically:

1. Any number of shared borrows may be live at once.
2. An exclusive borrow may be live only if no other borrow of the
   same owner is live.
3. While an exclusive borrow is live, the owner itself cannot be
   read, assigned or moved; access goes through the borrow.
4. While any borrow is live, the owner cannot be moved or
   assigned, and cannot be mutated (index assignment, `push`)
   while a shared borrow is live.
5. A shared borrow copies like a copy type. An exclusive borrow
   moves: `let w2: &mut int[] = w;` kills `w`.

A borrow bound with `let` lives until the end of its enclosing
block (lexical scope). A borrow written directly in a call
argument or expression lives until the end of that statement, so
`f(&x, &mut x)` is rejected: both borrows are live during the
call. Ending a borrow early is done with an inner block today;
last-use (non-lexical) lifetimes are a later stage, see roadmap.

### Lifetimes and escape analysis

A borrow must never outlive its owner. Concretely:

- Returning a borrow of a local is an error:
  `fn bad() -> &string { let s: string = "paw"; return &s; }`
- Storing a borrow in a global, an array element or another owned
  container is an error (borrows are not owned values).
- Returning an owned value is fine: ownership moves to the caller.
- The one useful returning-borrow case, passing through a borrowed
  parameter, needs lifetimes in signatures. Proposed elision for
  the common case, to be decided by the DAO:

  ```paw
  fn first_word(s: &string) -> &string { ... }
  // the returned borrow lives as long as the borrow of s
  ```

  With more than one borrowed parameter the programmer would name
  the lifetime. The pilot checker does not implement signature
  lifetimes and rejects every returned borrow; that is a stated
  gap, not the final design.
- Globals are never moved and never freed. They may be borrowed
  shared; an exclusive borrow of a global is allowed only inside
  one function at a time, which the checker treats like any other
  exclusive borrow. Long term, globals should become shared-only
  or move behind an explicit cell type.
- Future `spawn` with real concurrency: a task may only receive
  owned values (moved in) or copy types, never a borrow of a local
  that could die while the task runs.

### Arrays of owned elements

`string[]` owns its elements. Indexing reads an element through a
shared borrow of the array; it does not move the element out,
because that would leave a hole. Getting an owned copy of an
element will need an explicit clone operation. The pilot checker
currently treats `let s: string = xs[i];` as a plain read, so it
aliases the element pointer. That is an honest gap: safe only
while nothing is ever freed, and it must be closed before the
freeing stage.

`push` mutably borrows the array (it may reallocate the element
buffer) and moves the element in. This is why no borrow of an
element may be live across a `push`; element borrows do not exist
in the language yet, which keeps this simple for now.

### Builtins

Builtins are classified once, in the checker and later in `pawc`:

| Builtin | Access |
|---|---|
| `print`, `say`, `task`, `spawn`, `len`, `char_at`, `substr`, `write_file`, `write_stdout`, `str_to_int`, `exec`, `getenv`, `read_file` | shared borrow of string/array args |
| `push` | exclusive borrow of the array, moves the element |
| `chr`, `int_to_str`, `read_line`, `read_bytes`, `arg` | produce a new owned string |
| `arg_count`, `stdin_eof`, `exit` | copy types only |

## Mapping to the current leaking runtime

The runtime is transitional and stays that way until the checker
is enforced everywhere. Stage by stage:

- Now: everything leaks, pointers are copied freely, aliasing is
  possible. The checker is a lint-level pilot; rejecting a program
  in `pawcheck` does not change what `pawc` compiles or what the
  runtime does.
- Checker enforced, runtime still leaking: programs are proven
  move/borrow correct, but nothing is freed. This is the safe
  order: first prove the discipline on the whole codebase, then
  turn on freeing. Memory use does not improve in this stage and
  we should not claim it does.
- Freeing stage: the compiler inserts a drop at the end of the
  owner's scope (and before reassignment), moved-from variables
  drop nothing, borrows drop nothing, returning moves the drop
  responsibility to the caller. Arrays drop their owned elements,
  then the buffer, then the header.
- Provenance problem that must be solved before freeing strings:
  today a `string` pointer may point at read-only literal data, a
  `malloc` result, `argv`, or `getenv` storage. Freeing a literal
  or `argv` would crash. The freeing stage therefore needs owned
  strings to always be heap allocations with a known header (for
  example a length/capacity header word before the bytes, with
  literals copied on first ownership or marked immortal), so drop
  knows what it may free. Ownership rules alone do not fix this;
  the runtime representation has to change with them.

## The pilot checker: `tools/pawcheck.paw`

Implemented now, in PawLang itself, as a standalone tool. It is
not integrated into `pawc`: `pawc` cannot even parse `&x` yet (its
lexer has no `&` symbol), so the checker scans source text with
its own lexer that understands the proposed syntax.

Enforced by the pilot, with line numbers:

- use after move (including through a borrowing builtin such as
  `print(s)` after `s` moved);
- exclusive borrow while a shared borrow is live, shared borrow
  while an exclusive borrow is live, and two exclusive borrows;
- move or assignment of a borrowed owner, mutation while
  shared-borrowed, reading an owner while mutably borrowed;
- returning a borrow of a local (escape);
- moving a global;
- signature-aware calls: plain parameters move owned arguments,
  `&` parameters share, `&mut` parameters exclude, builtins follow
  the table above.

Not enforced yet, honestly:

- branches and loops are scanned linearly: a move inside one
  branch counts as moved after the branch (conservative, can
  false-positive), and a move inside a loop body is not rechecked
  for the second iteration (can false-negative);
- no signature lifetimes, no reborrowing (`&*w`), no element
  borrows, no clone;
- `let s: string = xs[i];` aliases instead of cloning, see above;
- unknown variables and type errors are ignored; that is `pawc`'s
  job and the pilot does not duplicate it;
- nothing is freed; the runtime still leaks by design.

Migration cost, measured with the pilot on the current tree
(linear approximation, so treat counts as an upper bound):
`examples/hello.paw`, `fembo`, `sexiarz-tools` and `swarm-manager`
already pass. `examples/strings.paw` has 3 errors (all from
`shout(joined)` moving `joined`; the fix is `shout(s: &string)`
and `shout(&joined)`). `compiler/pawc.paw` has 9, `lsp/paw-lsp.paw`
has 66, `examples/pelikan.paw` has 37. So the discipline is
adoptable, but the compiler and LSP need a real annotation pass
before enforcement, mostly changing read-only string parameters
to `&string`.

Open design question for the DAO: plain parameters move (the
textbook rule used here), which makes existing read-only
parameters a breaking change until annotated. The alternative,
plain parameters borrow shared by default with an explicit
take/own marker for moves, is more compatible but makes moves
less visible. The pilot implements plain-moves; the DAO can flip
this before integration, and the checker change is one table.

## Roadmap

0. Pilot (this change): design doc, standalone `pawcheck`, sample
   tests in `tests/ownership/`. No `pawc` change, no runtime
   change, DAO #871 pending.
1. Syntax in `pawc`: lexer learns `&`, parser learns borrow
   expressions and `&` / `&mut` types (new node kind and type
   codes), codegen treats a borrow as the plain pointer. Bootstrap
   `bootstrap/pawc.c` kept in sync, self-hosting fixed point
   re-verified. Checker ported into `pawc` as an AST pass between
   parse and codegen, first as warnings.
2. Annotation pass: builtins classified in the compiler, examples,
   `pawc.paw` and the LSP annotated until the checker is clean on
   the whole tree.
3. Enforcement: checker errors become compile errors. Runtime
   still leaks; no memory claim yet.
4. Runtime representation: owned string/array headers, literal
   provenance, drop insertion at scope exit and reassignment,
   `free` in the runtime. Leak tests (valgrind or ASan on the
   examples) become part of the test suite.
5. Refinements: last-use lifetimes so borrows end at last use
   instead of block end, signature lifetimes with elision,
   reborrowing, explicit clone, element borrows with the `push`
   invalidation rule.
6. Later, only if the DAO wants them: structs and enums with
   owned fields, a shared-ownership cell for graphs, move-into-task
   for real `spawn` concurrency.

## Tests

`tests/ownership/run.sh` builds `pawcheck` with the self-hosted
compiler and checks: a valid program using shared borrows, an
exclusive borrow in a block, `&` / `&mut` parameters, a move and
copy types passes; use-after-move, exclusive-while-shared, double
exclusive, move-while-borrowed and returning a local borrow are
each rejected with the expected message. It is deliberately not
wired into `tests/run.sh` until stage 1 integration.
