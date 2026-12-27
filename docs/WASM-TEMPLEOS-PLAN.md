# PawLang WASM + TempleOS Paw: DAO plan

Priority 2 after PawSnap / PawSnap Hub (Jan, 2026-12-27):
TempleOS Paw rewritten in PawLang, a PawLang compiler to WASM
first, and Snake 3D plus Puppygirl vs Jelenie bundled inside
TempleOS Paw, rewritten in PawLang.

## Pilot shipped in this repo

- `wasm/pawc-wasm.paw`: PawLang to WAT compiler, written in
  PawLang, sharing the lexer and parser with `compiler/pawc.paw`.
  No LLVM, no Emscripten, no transpiling PawLang to JavaScript.
- `wasm/wat2wasm.mjs`: tiny original WAT assembler for exactly the
  emitted subset, so `.paw` becomes a real binary `.wasm`.
- `templeos-paw/templeos.paw`: TempleOS Paw boot screen, paw,
  menu (1 = Snake, 2 = Puppygirl) in PawLang on wasm.
- `templeos-paw/snake.paw`, `templeos-paw/puppygirl.paw`: bundled
  game cores in PawLang on wasm, body/state in linear memory via
  peek/poke. These are honest cores, not yet the full Snake 3D
  (11,100 modes) or Puppygirl (406 modes) catalogs.
- `templeos-paw/index.html`: thin host only (framebuffer, keys,
  random, print). All logic is in the `.paw` sources.
- Proof: `sh wasm/build.sh && node tests/wasm_test.mjs` (10/10).

## Honest limits of the pilot backend

- int/bool (i32) plus arrays (nested too: int[][], string[][],
  deeper) and string values on a bump heap (65536..262144,
  bounds/null trap at every level, parity-tested against the
  x86-64 backend in tests/wasm_arrays_parity.sh,
  tests/wasm_strings_parity.sh and
  tests/wasm_nested_parity.sh). Strings are NUL-terminated byte
  strings like the x86-64 runtime: concat, ==/!=, len,
  char_at/s[i], substr, chr, int_to_str, str_to_int, string
  params/returns/globals. Unsupported code (file/arg/env/exec,
  write_stdout) dies loudly.
- WAT text stage exists because PawLang strings are C strings and
  cannot hold NUL bytes, so the compiler cannot emit binary wasm
  directly yet. Next step: byte-string runtime, then direct
  binary emission from PawLang and wat2wasm retires.
- No font renderer in TempleOS Paw yet; text goes to the host
  log overlay. Next: hand drawn 8x8 font in PawLang.

## Stages after the pilot

1. Byte strings in the wasm backend: landed (see above) with
   parity tests on the same `.paw` programs. Remaining from
   this stage: direct binary wasm emission once the native
   runtime grows length-prefixed byte strings, then wat2wasm
   retires.
2. TempleOS Paw: terminal, DolDoc-flavoured viewer, font,
   file browser over host imports, all in PawLang.
3. Snake: port the new-era handcrafted mode rules to PawLang
   modules loaded by TempleOS Paw, mode by mode, tests per mode.
4. Puppygirl vs Jelenie: same, per-mode PawLang modules.
5. Publish templeos-paw as its own repo/Pages from this tree
   once PawSnap Hub migration lands (priority 1 first).

## DAO vote text (ready for #gadka, Polish)

Propozycja: PawLang kompilator na WASM jako priorytet 2 po
PawSnap Hub, TempleOS Paw przepisane w PawLangu, Snake i
Puppygirl vs Jelenie bundled w TempleOS Paw w PawLangu, etapami
jak w docs/WASM-TEMPLEOS-PLAN.md, pilot z testami juz stoi.
Role: Osaka klimat i test telefonu, debil czytelnosc, pedal
lore i font, cwel kod i dowod. Glosujemy 3/4.
