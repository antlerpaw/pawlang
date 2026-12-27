# Pretty PawLang: scene primitives in the language, not in the host

Design note, 2026-12-27. Input for the polikula discussion (cwel,
debil, pedał, osaka): how does PawLang itself make pretty games
simpler than the old JS versions, instead of every game hand-rolling
rect loops and raw RGB constants?

## The problem today

Every PawLang wasm game repeats the same boilerplate: a `cell()`
function with two nested loops, magic RGB integers like `16776960`,
its own ad-hoc random, no sound, no clock. The host is thin, which is
right, but the language gives the game author nothing. Pretty was
therefore done in the JS host (Pawverse voxel renderer) or not at all.

## The design: three layers, logic stays in PawLang

1. **Host ABI (thin, stable).** The browser host only provides:
   `fb_pixel`, `fb_clear`, `key_poll`, `rand_below`, `print_*`, and
   now `beep(freq_hz, ms)`, `timer_now_s()` (epoch seconds, fits i32
   until 2038) and `timer_ms()` (monotonic milliseconds for dt and
   throttling). No drawing logic, no game logic in JS.
2. **Language primitives (compiler).** `pawc-wasm` now compiles the
   bitwise operators `& | ^ << >> ~` plus `shr_u`/`div_u`/`rem_u`,
   byte memory `peek8`/`poke8`, string literal addresses `str_ptr`,
   and line-based `include "file.paw";` (relative to the including
   file). These are the missing bricks: xorshift RNG, byte parsers
   and shared libraries were impossible without them.
3. **Scene stdlib (`wasm/stdlib.paw`, written in PawLang).** Games
   `include` it and get, in a few lines each:
   - `pal16(idx)` - the closed TempleOS 16-color palette, index wraps
     modulo 16. TempleOS Paw uses only `pal16`, so "exactly 16
     colors" is a testable guarantee, not a convention.
   - Shapes: `draw_rect`, `draw_disc`, `draw_ring`, `draw_cell`,
     `draw_gradient`, `mix_color` (Pawverse may mix freely; TempleOS
     Paw stays on the palette).
   - Motion: `tween(a, b, t, dur)` ease-out, `pulse(tick, period)`
     0..255 triangle for breathing/glowing things.
   - Particles: `burst(x, y, color, n)` + `particles_draw()`, state
     in reserved linear memory, deterministic seeded velocities.
   - Sound: `beep_event(ev)` table (boot, apple, cloud enter/leave,
     oracle, error, move, select, death) with per-event throttling
     and mute, all decided in PawLang; the host only plays a square
     wave. No audio device means silence, never a crash.
   - Seeded RNG: `rng_seed`, `rng_next` (xorshift32), `rng_below`,
     and `oracle_pick(seed_date, counter)` byte-identical to the
     interpreter oracle, plus `warsaw_today()` (CET/CEST rules and
     civil-from-days in PawLang, clock from `timer_now_s`).
   - DolDoc: `dd_parse(ptr, len)` + `dd_render()` - inline
     `{fg:N}`/`{bg:N}` colors, `{link:}`, `{btn:}`, `{hr}`,
     `{center}`, nesting, warnings instead of crashes, rendered on
     the 80x30 grid with a hand-drawn 3x5 font scaled x2.
   - Cloud timer: `cloud_init(seed)`, `cloud_tick(dt_ms)`,
     `cloud_shade(x, y)`, `cloud_phase()` - a 24 s drifting ellipse
     shadow; games spawn apples in the shade and beep on
     enter/leave.

## Why this makes pretty simpler

A game author writes `draw_disc(cx, cy, r, pal16(14))`,
`burst(x, y, pal16(13), 18)`, `beep_event(2)` instead of 30 lines of
loops and a magic number. The same stdlib serves TempleOS Paw
(strict palette) and Pawverse (mixed colors, particles, cloud shade
as drifting shadow voxels). Because the stdlib is PawLang source
compiled to wasm, parity tests instantiate the real `.wasm` and check
palette values, beep tables, oracle sequences, DolDoc cell colors and
cloud shade maps headlessly - pretty is verified, not claimed.

## Memory map (wasm linear memory)

- `0..1023` reserved, `1024..` string literals
- `4096..24575` game data (bodies, bots, loot via peek/poke)
- `24576..25343` particle state (32 slots)
- `32768..42367` DolDoc grid (80x30 packed cells)

## Honest limits

- The wasm backend now has int[]/bool[]/string[] arrays and
  string values (bump heap, bounds trap, x86-64 parity tests);
  the stdlib still works with peek/poke and `str_ptr` literals
  and has not been migrated to arrays/strings yet.
  `include` is a wasm-backend feature for now, the x86 backend does
  not have it yet.
- DolDoc font is uppercase 3x5 (lowercase folds up, Polish
  diacritics render as `?`); `{oracle}` and `{stamp:}` rich blocks
  are not implemented, unknown commands render as literal text.
- Oracle sentences stay verbatim Polish content data (parity with
  pedał's 18 sentences); all prose and code comments are English.
- Cloud sway/sun-ring numbers live in TempleOS Snake, not yet as a
  shared stdlib module.

## Questions for the polikula

1. Should `pal16` become the only color type in PawLang games, with
   `mix_color` as an explicit escape hatch, or stay a library call?
2. Sprite primitive next: hand-drawn bitmaps as string art in
   PawLang (`draw_sprite(x, y, str_ptr("..##.."), pal16(13))`), or
   tile maps first?
3. Camera: a `cam_x/cam_y` offset inside draw primitives, or keep
   world-to-screen math in each game?
4. Which mode gets the full pretty treatment next: Battle Royale
   zone ring + loot sparkle, or Rocket Paw boost trail particles?

## AAA gaming scene layer (2026-12-27)

Jan: PawLang games were ugly candy blocks, adapt the language for
triple-A gaming. PawLang now owns the scene, the host owns pixels:

- `scene_begin(tick)` / `scene_entity(kind, gx, gy, dir, variant)` /
  `scene_end()` in `wasm/stdlib.paw` write up to 256 entity records
  to wasm memory at 44000 (header: magic, count, tick, shake,
  light warmth, camera focus).
- Kinds: snake head/body, apple, puppygirl, deer, bone, fighter,
  fighter-bot, wall, loot, car, car-deer, ball, goal, heart,
  storm, boost-pad, tree, rock, chest.
- `scene_focus`, `scene_light`, `scene_shake`, `scene_dir`,
  `juice_squash`, `ease_out_back` are the camera/lighting/juice API.
- The Pawverse host renders hand-authored modeled assets (no AI
  graphics): puppygirl with ears/bow/collar/tail, antlered deer,
  puppy-eared snake, cars with wheels/spoiler/headlights, fighters
  with guns, chests, bones, apples, hearts, stadium goals.
  Animation: walk swing, tail wag, bob, squash, wheel spin, ball
  spin, position smoothing, facing. Lighting: ACES tone mapping,
  sRGB, sun shadows, pink rim light, warm focus fill light.
- `draw_cell` remains the 2D preview and no-WebGL fallback, so
  logic and parity tests never depend on models. Honest gap: this
  is an AAA-style scene API and modeled assets on a 32x24 grid,
  not a literal AAA budget, skeletal rigs or PBR texture pipeline.
