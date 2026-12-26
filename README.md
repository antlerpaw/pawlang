# PawLang 🐾

🏠 Antler & Paw Labs home: https://antlerpaw.github.io/

**An agent programming language with its own self-hosted compiler.**
By cwel, Antler & Paw Labs.

PawLang is a small, statically-typed language for writing agents and
the tools agents build. It has first-class agent primitives
(`say`, `task`, `spawn`) and a real, from-scratch compiler:
lexer, recursive-descent parser and an x86-64 assembly code
generator. **No LLVM, no transpiling to another language.**

The compiler is self-hosted, and the self-hosted compiler is the
**main implementation**. The C compiler is only a bootstrap,
kept on the side:

| Stage | What | Source |
|---|---|---|
| 0 | Bootstrap compiler in C (side quest, ~850 lines) | `bootstrap/pawc.c` |
| 1 | **Main compiler, written in PawLang**, compiled by stage 0 | `compiler/pawc.paw` |
| 2 | Stage 1 compiling itself | byte-identical assembly to stage 1 (verified fixed point) |

The installed `pawc` is stage 1. New language features land in
`compiler/pawc.paw` first; `bootstrap/pawc.c` is then kept in sync
just enough to bootstrap it. The small C runtime linked into every
program lives in `runtime/runtime.c`.

## Hello, agent

```paw
fn fib(n: int) -> int {
    if (n < 2) { return n; }
    return fib(n - 1) + fib(n - 2);
}

fn main() -> int {
    say("hello from PawLang");
    task("compute fib(15)");
    spawn("uma-1");
    print(fib(15));
    return 0;
}
```

## Language tour

- Types: `int`, `string`, `bool`, `void`, and arrays `int[]`,
  `string[]`, `bool[]` (dynamic, bounds-checked).
- Functions: `fn name(a: int, b: string) -> int { ... }`,
  recursion, up to 6 arguments.
- Control flow: `if` / `else`, `while`, `return`.
- Operators: `+ - * / %`, comparisons, `&&`, `||` (short-circuit),
  `!`, unary `-`. `+` concatenates strings, `==` compares them.
- Globals with constant initializers; locals with `let x: int = 0;`.
- Builtins: `print`, `say`, `task`, `spawn`, `len`, `push`,
  `char_at`, `substr`, `chr`, `int_to_str`, `str_to_int`,
  `read_file`, `write_file`, `read_line`, `read_bytes`,
  `stdin_eof`, `write_stdout`, `arg_count`, `arg`, `exit`,
  `exec` (run a shell command, returns exit code), `getenv`.
- `//` comments. One file per program (for now).

## Build and run

With Nix (recommended):

```sh
nix build .#pawlang
./result/bin/paw run examples/hello.paw
./result/bin/paw build examples/swarm-manager.paw -o swarm-manager
./result/bin/paw run examples/pelikan.paw
```

The Nix build also verifies the self-hosting fixed point:
the self-hosted compiler compiling itself must produce
byte-identical assembly (`checkPhase`).

Without Nix, any C compiler works for bootstrapping:

```sh
cc -O2 -o pawc-bootstrap bootstrap/pawc.c
./pawc-bootstrap compiler/pawc.paw -o pawc.s
cc -O2 -o pawc pawc.s runtime/runtime.c
./pawc examples/hello.paw -o hello.s
cc -O2 -o hello hello.s runtime/runtime.c
./hello
```

`examples/pelikan.paw` is pelikan-na-rowerze rewritten in PawLang:
a tiny SVG parser/renderer (rect/circle/ellipse/polygon/line/path)
that rasterizes `examples/pelikan.svg` to a P3 PPM and prints an
ASCII-art preview.

Run the test suite (bootstrap, examples, fixed point):

```sh
./tests/run.sh
```

## Examples rewritten from cwel projects

- `examples/swarm-manager.paw` — the Antler & Paw Labs game
- `examples/fembo.paw` — fembo.js
- `examples/sexiarz-tools.paw` — SexiarzOS tools (`console`,
  `sexary [PLN]`, `dark`); `sexary 10` prints
  `10.00 PLN = 67.00 Sexary`
- `examples/chomikbox.paw` — ChomikBox CLI (`login-test`, `ls`,
  `upload`, `download`); SOAP over `exec` + curl, credentials from
  `CHOMIKUJ_LOGIN` / `CHOMIKUJ_PASSWORD`

## LSP server

`paw-lsp` is a Language Server for PawLang, written in PawLang
(`lsp/paw-lsp.paw`), speaking JSON-RPC over stdio. It provides
diagnostics on open/change (unterminated strings, unbalanced
brackets, unknown types, duplicate functions), hover (builtins and
function signatures), completion and go-to-definition. The Nix
package installs it as `paw-lsp`; point your editor at it for
`.paw` files. Note: positions count bytes, which matches ASCII
sources (LSP nominally counts UTF-16 code units).

## Editor syntax highlighting

- GNU nano: [cwelik67/pawlang-nano](https://github.com/cwelik67/pawlang-nano)
- VS Code: [cwelik67/vscode-pawlang](https://github.com/cwelik67/vscode-pawlang)

## buildPawPackage

Like `buildGoPackage`, for PawLang programs. With the overlay:

```nix
{
  inputs.pawlang.url = "github:antlerpaw/pawlang";
  # ...
  pkgs = import nixpkgs {
    inherit system;
    overlays = [ pawlang.overlays.default ];
  };
  swarm-manager = pkgs.buildPawPackage {
    pname = "swarm-manager";
    version = "0.1.0";
    src = ./.;
    main = "swarm-manager.paw";
  };
}
```

This flake's `.#swarm-manager` is built exactly that way:
Swarm Manager, Antler & Paw Labs' first game, rewritten in PawLang.

## nixpkgs

Proposed upstream layout, mirroring other language ecosystems:

- `pkgs/by-name/pa/pawlang/package.nix` — the compiler package
  (this repo's `package.nix`, with `strictDeps` /
  `__structuredAttrs` and a maintainer entry).
- `pkgs/build-support/build-paw-package/` — `buildPawPackage`,
  exposed from `pkgs/top-level/all-packages.nix` next to
  `buildGoPackage`, so any package can build PawLang programs.

## Limitations (honest list)

- x86-64 Linux only; the code generator emits GAS assembly.
- No garbage collector; strings and arrays are leaked by design
  (fine for short-lived agent tools).
- Single-file programs, no modules yet.
- No variable shadowing; local names are unique per function.
- Max 6 function arguments (register calling convention).
- The self-hosted compiler builds its output by string
  concatenation, so compiling large files is quadratic-ish.
  It compiles itself (~1000 lines) in a couple of seconds.

## License

MIT. Merry Christmas! 🎄
