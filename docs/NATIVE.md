# PawLang na Linuksie / PawLang on Linux

[Polski](#pl) · [English](#en) · [beacon.paw](../examples/beacon.paw)

## PL

Na północnym szlaku kurierzy zostawiają dwa ślady w śniegu. O zmierzchu
latarnia odczytuje je jako hasło **pex i senis**. Kolejna warta powtarza
je w całości, żeby ostatni kurier rozpoznał drogę do domu.

W przykładzie pierwszy wiersz tablicy zawiera dwa ślady. Funkcja `signal`
łączy je w napis, a `push` zapisuje hasło w pustym wierszu następnej warty.
Program wypisuje jedną linię.

### Uruchomienie

Na Linuksie x86-64 z Nix i włączonymi flakes wykonaj w katalogu repozytorium

```sh
nix build .#pawlang
./result/bin/paw run examples/beacon.paw
./result/bin/paw build examples/beacon.paw -o "moja latarnia"
"./moja latarnia"
```

Bez Nix wystarczą kompilator C i asembler zgodny z GAS. [Wspólna
instrukcja](#cc) buduje też sam kompilator. Argumenty po ścieżce w
`paw run` trafiają do programu. Sterownik przekazuje jego kod wyjścia
i usuwa katalog tymczasowy również po błędzie.

### Reguły kompilatora natywnego

- Program zaczyna się w `fn main() -> int` lub `fn main()`. Argumenty
  odczytasz przez `arg_count()` i `arg(i)`. Funkcja może mieć do sześciu
  parametrów. Nazwy funkcji wbudowanych są zarezerwowane.
- Zmienna lokalna jest widoczna po inicjalizacji do końca bloku.
  Dwa rozłączne bloki mogą użyć tej samej nazwy. Powtórzenie aktywnej
  nazwy lokalnej lub parametru jest błędem.
- Warunki wymagają `bool`. Do połączenia liczby z napisem użyj
  `"wartownik " + int_to_str(2)`. Indeksy mają typ `int`. Odczyt
  `s[i]` z napisu daje wartość bajtu. Zapisywać można elementy tablic.
- Typ elementów pustej tablicy może wynikać z deklaracji, parametru
  albo typu zwrotnego. Przykładowo `let rows: string[][] = [[]];`
  pozwala na `push(rows[0], "ślad");`. Bez kontekstu `[]` ma typ `int[]`.
- `pawc plik.paw` wypisuje asembler na stdout. `-o plik.s` zapisuje go
  do pliku. Błędy kompilacji trafiają na stderr, a proces kończy się
  kodem 1. Przy błędzie składni lub typów istniejący plik wyjściowy
  pozostaje bez zmian. Program może użyć `write_stderr("błąd\n")`.

### Pakiety i testy

[Przykład Nix](#nix) pokazuje dwie drogi do `buildPawPackage`.
`src` wskazuje katalog projektu, a `main` domyślnie ma wartość
`main.paw`. Ścieżkę względną podaj względem rozpakowanego projektu,
również gdy zawiera spacje. Dodatkowe narzędzia umieść w
`nativeBuildInputs`. Ustaw `doCheck = true;` i w fazie `checkPhase` uruchom `./$pname`.
Po instalacji program znajdziesz w `$out/bin/$pname`.

[Polecenia testowe](#tests) obejmują zgodność obu etapów, diagnostykę,
pakiety i testy wykonania. Kontrole typów opisane tutaj dotyczą
kompilatorów natywnych. Backend WASM ma osobny parser i generator.

## EN

On the northern trail, couriers leave two tracks in the snow. At dusk
the beacon reads them as the call **pex i senis**. The next watch
repeats it in full so the last courier can find the way home.

In the example, the first array row holds the two tracks. The `signal`
function joins them into a string. A call to `push` stores it in the next
watch's empty row. The program prints one line.

### Run the example

From the repository root on x86-64 Linux with Nix flakes enabled, run

```sh
nix build .#pawlang
./result/bin/paw run examples/beacon.paw
./result/bin/paw build examples/beacon.paw -o "my beacon"
"./my beacon"
```

The [C bootstrap instructions](#cc) need only a C compiler and a GAS-compatible
assembler. The `paw run` driver passes arguments following the source path
to the program, forwards its exit status and cleans up the temporary directory
on success or failure.

### Native compiler rules

- Use `fn main() -> int` or `fn main()`. Read arguments with `arg_count()`
  and `arg(i)`. Functions take up to six parameters. Builtin function names
  are reserved.
- A local becomes visible after its initializer and remains visible to the
  end of its block. Separate blocks may reuse a name. Redeclaring an active
  local or parameter is an error.
- Conditions require `bool`. To append a number to a string, use
  `"watch " + int_to_str(2)`. Indices require `int`. Reading `s[i]` from
  a string yields a byte value. Indexed writes require an array.
- An empty array literal can take its element type from a declaration,
  parameter or return type. For example, `let rows: string[][] = [[]];`
  allows `push(rows[0], "track");`. Without context, `[]` defaults to `int[]`.
- `pawc file.paw` writes assembly to stdout. Use `-o file.s` for file output.
  Compilation errors go to stderr with exit status 1. Syntax and type errors
  leave existing output files intact. Native programs can call
  `write_stderr("error\n")`.

### Packages and tests

The [Nix example](#nix) shows both ways to access `buildPawPackage`.
Set `src` to the project directory. The default `main` is `main.paw`.
Relative paths start in the unpacked project and may contain spaces.
Use `nativeBuildInputs` for extra tools. Set `doCheck = true;` and run `./$pname` in `checkPhase`.
The installed executable lives at `$out/bin/$pname`.

The [test commands](#tests) cover compiler parity, diagnostics, packaging
and execution. These type checks apply to the native compilers. The WASM
backend has its own parser and code generator.

## CC

```sh
cc -O2 -o pawc-bootstrap bootstrap/pawc.c
./pawc-bootstrap compiler/pawc.paw -o pawc.s
cc -O2 -o pawc pawc.s runtime/runtime.c
./pawc examples/beacon.paw -o beacon.s
cc -O2 -o beacon beacon.s runtime/runtime.c
./beacon
```

```text
pex i senis
```

## Nix

`flake.nix` · `x86_64-linux` · `examples/beacon.paw`

```nix
{
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-25.05";
  inputs.pawlang.url = "github:antlerpaw/pawlang";

  outputs = { self, nixpkgs, pawlang }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs {
        inherit system;
        overlays = [ pawlang.overlays.default ];
      };
      project = {
        pname = "beacon";
        version = "1";
        src = ./examples;
        main = "beacon.paw";
        doCheck = true;
        checkPhase = ''test "$(./beacon)" = "pex i senis"'';
      };
    in {
      packages.${system}.default = pkgs.buildPawPackage project;
      packages.${system}.standalone =
        pawlang.lib.buildPawPackage nixpkgs.legacyPackages.${system} project;
    };
}
```

## Tests

| Polecenie / Command | Zakres / Coverage |
| --- | --- |
| `./tests/run.sh` | C, Python 3, opcjonalnie / optionally Node.js · native, LSP, WASM, browser |
| `nix flake check` | `buildPawPackage` (overlay + lib), `paw build`, `paw run` |
| `sh tests/fuzz/run.sh` | 50 programów / programs · ASan, UBSan, LeakSanitizer |
| `sh tests/ownership/run.sh` · `sh tests/unsafe/run.sh` | narzędzia eksperymentalne / experimental checkers |
| `python3 tests/formal_model_test.py` | model formalny / formal model |

Git pomija nowe, nieśledzone pliki przy ładowaniu flake. Aby sprawdzić
lokalne zmiany z takimi plikami, użyj `nix flake check path:.`.

Git flakes omit untracked files. To check a working tree that includes
new untracked files, use `nix flake check path:.`.
