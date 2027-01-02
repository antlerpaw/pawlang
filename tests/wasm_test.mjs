// PawLang -> WAT -> wasm tests. Run after wasm/build.sh.
// Includes parity tests for the five gaps (beeps, 16 colors,
// DolDoc colors, seeded oracle, cloud timer) against the
// interpreter tables and the swarm specifications, using a fake
// host that records beeps and controls the clock.
import { readFileSync } from "node:fs";
import assert from "node:assert";

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("ok - " + name);
}

// Fixed fake clock: 2026-12-27 11:00 UTC = 12:00 Warsaw (CET).
const FIXED_EPOCH_S = Date.UTC(2026, 11, 27, 11, 0, 0) / 1000;

const STDIN_INPUT = new TextEncoder().encode(
  "hello paw\r\n\nabcXYZrest\ntail");

async function load(path, seed = 67, envOverrides = {}) {
  const log = [];
  const raw = [];
  const hostEnv = { PAW_TEST_ENV: "orgia-67" };
  const hostArgv = ["hostenv", "alpha", "beta"];
  const pixels = new Map();
  const beeps = [];
  let state = seed;
  let memory = null;
  let nowMs = 0;
  // Fake stdin mirroring runtime/runtime.c semantics.
  let stdinPos = 0;
  let stdinEof = false;
  let stdinStash = new Uint8Array(0);
  // Fake filesystem + shell mirroring runtime/runtime.c: read
  // error is -1, write is 0/1 (paths with a directory part fail,
  // the fake has no directories), exec is the exit status and
  // the printf redirect really creates the file in the fake FS.
  const files = new Map();
  const execCalls = [];
  let fileStash = new Uint8Array(0);
  const env = {
    print_i32: (v) => log.push(String(v)),
    print_str: (ptr, len) => {
      const bytes = new Uint8Array(memory.buffer, ptr, len);
      log.push(new TextDecoder().decode(bytes));
    },
    fb_pixel: (x, y, color) => pixels.set(x + "," + y, color),
    fb_clear: (color) => { pixels.clear(); pixels.set("clear", color); },
    key_poll: () => 0,
    rand_below: (n) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state % n;
    },
    beep: (freq, ms) => beeps.push([freq, ms]),
    timer_now_s: () => FIXED_EPOCH_S,
    timer_ms: () => nowMs,
    env_len: (ptr, len) => {
      const name = new TextDecoder().decode(
        new Uint8Array(memory.buffer, ptr, len));
      return new TextEncoder().encode(hostEnv[name] ?? "").length;
    },
    env_copy: (ptr, len, dst) => {
      const name = new TextDecoder().decode(
        new Uint8Array(memory.buffer, ptr, len));
      new Uint8Array(memory.buffer).set(
        new TextEncoder().encode(hostEnv[name] ?? ""), dst);
    },
    arg_count: () => hostArgv.length,
    arg_len: (i) => new TextEncoder().encode(
      i >= 0 && i < hostArgv.length ? hostArgv[i] : "").length,
    arg_copy: (i, dst) => new Uint8Array(memory.buffer).set(
      new TextEncoder().encode(
        i >= 0 && i < hostArgv.length ? hostArgv[i] : ""), dst),
    write_stdout: (ptr, len) => raw.push(new TextDecoder().decode(
      new Uint8Array(memory.buffer, ptr, len))),
    stdin_read_line_len: () => {
      if (stdinPos >= STDIN_INPUT.length) {
        stdinEof = true;
        stdinStash = new Uint8Array(0);
        return 0;
      }
      let end = STDIN_INPUT.indexOf(10, stdinPos);
      if (end < 0) end = STDIN_INPUT.length;
      let line = STDIN_INPUT.subarray(stdinPos, end);
      stdinPos = end < STDIN_INPUT.length ? end + 1 : end;
      while (line.length > 0 &&
             (line[line.length - 1] === 13 ||
              line[line.length - 1] === 10)) {
        line = line.subarray(0, line.length - 1);
      }
      stdinStash = line;
      return stdinStash.length;
    },
    stdin_read_bytes_len: (count) => {
      const got = Math.min(count, STDIN_INPUT.length - stdinPos);
      stdinStash = STDIN_INPUT.subarray(stdinPos, stdinPos + got);
      stdinPos += got;
      if (got < count) stdinEof = true;
      return got;
    },
    stdin_copy: (dst) =>
      new Uint8Array(memory.buffer).set(stdinStash, dst),
    stdin_eof: () => (stdinEof ? 1 : 0),
    file_read_len: (ptr, len) => {
      const path = new TextDecoder().decode(
        new Uint8Array(memory.buffer, ptr, len));
      if (!files.has(path)) {
        fileStash = new Uint8Array(0);
        return -1;
      }
      fileStash = new TextEncoder().encode(files.get(path));
      return fileStash.length;
    },
    file_copy: (dst) =>
      new Uint8Array(memory.buffer).set(fileStash, dst),
    file_write: (pPtr, pLen, cPtr, cLen) => {
      const path = new TextDecoder().decode(
        new Uint8Array(memory.buffer, pPtr, pLen));
      if (path === "" || path.includes("/")) return 1;
      files.set(path, new TextDecoder().decode(
        new Uint8Array(memory.buffer, cPtr, cLen)));
      return 0;
    },
    exec: (ptr, len) => {
      const cmd = new TextDecoder().decode(
        new Uint8Array(memory.buffer, ptr, len));
      execCalls.push(cmd);
      if (cmd === "true" || cmd === "") return 0;
      if (cmd === "false") return 1;
      if (cmd === "exit 67") return 67;
      if (cmd === "printf orgia-67 > paw-exec.txt") {
        files.set("paw-exec.txt", "orgia-67");
        return 0;
      }
      return 127;
    },
    ...envOverrides,
  };
  const { instance } = await WebAssembly.instantiate(
    readFileSync(path), { env });
  memory = instance.exports.memory;
  return { ex: instance.exports, log, raw, pixels, beeps,
           files, execCalls,
           memory: () => memory,
           advanceMs: (ms) => { nowMs += ms; } };
}

const fib = await load("wasm/examples/fib.wasm");
check("fib main returns fib(10)=55", () => assert.equal(fib.ex.main(), 55));
check("fib print log", () =>
  assert.deepEqual(fib.log,
    ["hello from PawLang wasm", "610", "5050", "82"]));
check("fib exported recursion", () => assert.equal(fib.ex.fib(15), 610));
check("sum_to while+&&", () => assert.equal(fib.ex.sum_to(100), 5050));

// ---- gap probes (wasm/examples/gaps.paw + stdlib) ----
const gaps = await load("wasm/examples/gaps.wasm");
check("gaps main boots", () => assert.equal(gaps.ex.main(), 0));
check("bitwise operators compile and compute", () =>
  assert.equal(gaps.ex.bits_test(), 31));
check("tween ease-out endpoints and midpoint", () => {
  assert.equal(gaps.ex.tween_at(0), 0);
  assert.equal(gaps.ex.tween_at(10), 100);
  assert.ok(gaps.ex.tween_at(5) > 50, "ease-out is ahead at midpoint");
});
check("pulse triangle peaks mid-period", () => {
  assert.equal(gaps.ex.pulse_at(0), 0);
  assert.equal(gaps.ex.pulse_at(50), 255);
  assert.ok(gaps.ex.pulse_at(25) > 100 && gaps.ex.pulse_at(25) < 160);
});

// Gap 2: exactly the interpreter 16-color palette, wrapping.
const PALETTE = [0x000000, 0x0000aa, 0x00aa00, 0x00aaaa, 0xaa0000,
  0xaa00aa, 0xaa5500, 0xaaaaaa, 0x555555, 0x5555ff, 0x55ff55,
  0x55ffff, 0xff5555, 0xff55ff, 0xffff55, 0xffffff];
check("pal16 is exactly the 16 TempleOS colors", () => {
  for (let i = 0; i < 16; i++) assert.equal(gaps.ex.pal(i), PALETTE[i]);
});
check("pal16 wraps modulo 16 like resolve_color", () => {
  assert.equal(gaps.ex.pal(16), PALETTE[0]);
  assert.equal(gaps.ex.pal(-1), PALETTE[15]);
  assert.equal(gaps.ex.pal(31), PALETTE[15]);
});
check("mix_color endpoints are exact", () => {
  assert.equal(gaps.ex.mix_at(0), PALETTE[0]);
  assert.equal(gaps.ex.mix_at(10), PALETTE[15]);
});

// Gap 1: beep event table, throttling, mute.
check("beep events match the swarm table", () => {
  gaps.beeps.length = 0;
  for (const ev of [1, 2, 3, 4, 5, 6]) {
    gaps.ex.beep_test(ev);
    gaps.advanceMs(1000);
  }
  assert.deepEqual(gaps.beeps, [[523, 120], [1319, 60], [392, 180],
    [330, 140], [784, 220], [262, 80]]);
});
check("beep throttle drops same event inside 90 ms", () => {
  gaps.beeps.length = 0;
  gaps.ex.beep_test(2);
  gaps.advanceMs(50);
  gaps.ex.beep_test(2);
  gaps.advanceMs(100);
  gaps.ex.beep_test(2);
  assert.equal(gaps.beeps.length, 2);
});
check("beep mute silences everything", () => {
  gaps.beeps.length = 0;
  gaps.ex.mute_test(1);
  gaps.advanceMs(1000);
  gaps.ex.beep_test(1);
  gaps.ex.mute_test(0);
  gaps.advanceMs(1000);
  gaps.ex.beep_test(1);
  assert.deepEqual(gaps.beeps, [[523, 120]]);
});

// Gap 4: seeded oracle, parity with the interpreter algorithm
// x = (seed + counter) ^ 0x9e3779b9; xorshift32; sentence x % 18.
function oracleRef(seed, counter) {
  let x = (seed + counter) ^ 0x9e3779b9;
  if (x === 0) x = 0x9e3779b9;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return (x >>> 0) % 18;
}
check("oracle_pick matches interpreter xorshift32 for 60 counters", () => {
  for (let c = 0; c < 60; c++) {
    assert.equal(gaps.ex.oracle_idx(20261227, c),
                 oracleRef(20261227, c), "counter " + c);
  }
});
check("oracle seed 0 does not lock the RNG", () => {
  const picks = new Set();
  for (let c = 0; c < 18; c++) picks.add(gaps.ex.oracle_idx(0, c));
  assert.ok(picks.size > 4, "varied picks from seed 0: " + picks.size);
});
check("oracle speaks the exact sentence for the day", () => {
  gaps.log.length = 0;
  gaps.ex.oracle_speak(20261227, 0);
  assert.equal(gaps.log[0],
    "pieczątka na dziś: zrobiłeś dość, idź spać");
});
check("rng_below stays in range and is seeded", () => {
  gaps.ex.seed_rng(67);
  const a = [...Array(20)].map(() => gaps.ex.below_rng(32));
  gaps.ex.seed_rng(67);
  const b = [...Array(20)].map(() => gaps.ex.below_rng(32));
  assert.deepEqual(a, b);
  assert.ok(a.every((v) => v >= 0 && v < 32));
});
check("Warsaw date: CET, CEST and both DST switches", () => {
  const at = (y, mo, d, h, mi) =>
    gaps.ex.warsaw_at(Date.UTC(y, mo, d, h, mi) / 1000);
  assert.equal(at(2026, 11, 26, 23, 30), 20261227); // 00:30 CET next day
  assert.equal(at(2026, 11, 27, 11, 0), 20261227);
  assert.equal(at(2026, 6, 1, 22, 30), 20260702);   // 00:30 CEST
  assert.equal(at(2026, 2, 29, 0, 59), 20260329);   // 01:59 CET
  assert.equal(at(2026, 2, 29, 1, 0), 20260329);    // 03:00 CEST
  assert.equal(at(2026, 2, 28, 23, 30), 20260329);  // 00:30 CET Mar 29
  assert.equal(at(2026, 9, 25, 0, 59), 20261025);   // 02:59 CEST
  assert.equal(at(2026, 9, 25, 1, 0), 20261025);    // 02:00 CET
  assert.equal(at(2026, 9, 24, 22, 30), 20261025);  // 00:30 CEST
});

// Gap 3: DolDoc inline colors on the 80x30 grid.
gaps.ex.dd_load();
check("doldoc fg/bg runs land in the right cells", () => {
  assert.equal(gaps.ex.dd_fg_at(0, 0), 11);  // {fg:11}HI
  assert.equal(gaps.ex.dd_ch_at(0, 0), 72);  // H
  assert.equal(gaps.ex.dd_fg_at(3, 0), 15);  // {bg:1}{fg:15}PAW
  assert.equal(gaps.ex.dd_bg_at(3, 0), 1);
  assert.equal(gaps.ex.dd_fg_at(2, 0), 7);   // space after {/fg}
});
check("doldoc hr, link underline, bad color and unknown command", () => {
  assert.equal(gaps.ex.dd_ch_at(0, 1), 45);  // hr row of '-'
  assert.equal(gaps.ex.dd_ch_at(79, 1), 45);
  assert.equal(gaps.ex.dd_fg_at(0, 2), 9);   // {link:GO} is color 9
  assert.equal(gaps.ex.dd_flags_at(0, 2) & 1, 1); // plus underline
  assert.equal(gaps.ex.dd_warn(), 2);        // {fg:99} and {bogus}
});
check("doldoc renders only palette colors", () => {
  gaps.pixels.clear();
  gaps.ex.dd_draw();
  const colors = new Set(gaps.pixels.values());
  for (const c of colors) assert.ok(PALETTE.includes(c), "color " + c);
  assert.ok(colors.size >= 4, "several colors used: " + colors.size);
});

// Gap 5: cloud timer shade map, cycle wrap, dt independence.
function shadeMap() {
  let s = "";
  for (let y = 0; y < 24; y++)
    for (let x = 0; x < 32; x++) s += gaps.ex.shade_at(x, y);
  return s;
}
check("cloud shade is an ellipse patch, not empty or full", () => {
  gaps.ex.cloud_setup(20261227);
  const map = shadeMap();
  const shaded = [...map].filter((c) => c === "1").length;
  assert.ok(shaded > 40 && shaded < 300, "shaded cells: " + shaded);
  assert.equal(gaps.ex.phase_now(), 5);
});
check("cloud cycle wraps at 24 s and ignores dt slicing", () => {
  gaps.ex.cloud_setup(20261227);
  const before = shadeMap();
  for (let i = 0; i < 240; i++) gaps.ex.cloud_advance(100);
  assert.equal(shadeMap(), before, "same shade after full 24 s");
  gaps.ex.cloud_setup(20261227);
  for (let i = 0; i < 1500; i++) gaps.ex.cloud_advance(16);
  assert.equal(shadeMap(), before, "16 ms steps equal 100 ms steps");
  gaps.ex.cloud_setup(20261227);
  gaps.ex.cloud_advance(100000); // hidden tab: clamped, no teleport
  assert.notEqual(shadeMap(), "");
  assert.ok(Math.abs(gaps.ex.phase_now() - 5) <= 1,
    "phase barely moved after clamp: " + gaps.ex.phase_now());
});
check("cloud names rotate by phase quarter", () => {
  gaps.log.length = 0;
  gaps.ex.cloud_setup(0);
  gaps.ex.cloud_speak();
  assert.equal(gaps.log[0], "cumulus paw");
});

// Particles: burst lives, then dies out.
check("particle burst spawns and expires", () => {
  const alive = gaps.ex.burst_test();
  assert.equal(alive, 18);
  let left = alive;
  for (let i = 0; i < 80 && left > 0; i++) left = gaps.ex.particles_frame();
  assert.equal(left, 0);
});

// ---- TempleOS Paw on the stdlib ----
const temple = await load("templeos-paw/wasm/templeos.wasm");
check("templeos main boots with boot beep", () => {
  assert.equal(temple.ex.main(), 0);
  assert.ok(temple.log[0].includes("TempleOS Paw"));
  assert.deepEqual(temple.beeps[0], [523, 120]);
  assert.ok(temple.pixels.size > 5000, "paw drawn: " + temple.pixels.size);
});
check("templeos menu uses exactly the 16 palette colors", () => {
  temple.pixels.clear();
  temple.ex.frame(30, 0);
  const colors = new Set(temple.pixels.values());
  for (const c of colors) assert.ok(PALETTE.includes(c), "color " + c);
  assert.equal(colors.size, 16, "all 16 on the boot screen");
});
check("templeos frame selects snake with key 1", () =>
  assert.equal(temple.ex.frame(0, 49), 1));
check("templeos frame selects puppygirl with key 2", () =>
  assert.equal(temple.ex.frame(12, 50), 2));
check("templeos oracle key speaks seeded sentence and beeps", () => {
  temple.log.length = 0;
  temple.beeps.length = 0;
  temple.advanceMs(1000);
  temple.ex.frame(20, 51);
  assert.equal(temple.log[0],
    "pieczątka na dziś: zrobiłeś dość, idź spać");
  assert.deepEqual(temple.beeps, [[784, 220]]);
});
check("templeos DolDoc page renders palette colors", () => {
  temple.pixels.clear();
  temple.ex.frame(21, 52);
  const colors = new Set(temple.pixels.values());
  for (const c of colors) assert.ok(PALETTE.includes(c), "color " + c);
  assert.ok(colors.size >= 6, "doldoc colors: " + colors.size);
  temple.ex.frame(22, 48); // back to menu
});

const snake = await load("templeos-paw/wasm/snake.wasm");
check("snake init and step right, apple in cloud shade", () => {
  snake.ex.main();
  const x0 = snake.ex.get_head_x();
  snake.ex.frame(0, 0); // tick 0 steps
  assert.equal(snake.ex.get_head_x(), x0 + 1);
  assert.equal(snake.ex.is_alive(), 1);
  assert.equal(snake.ex.apple_in_shade(), 1);
  assert.ok(snake.pixels.size > 500, "snake drawn");
});
check("snake draws only palette colors", () => {
  snake.pixels.clear();
  snake.ex.frame(4, 0);
  for (const c of new Set(snake.pixels.values()))
    assert.ok(PALETTE.includes(c), "color " + c);
});
check("snake turns up, sway builds, dies on wall eventually", () => {
  snake.advanceMs(100);
  snake.ex.frame(8, 1);
  assert.ok(snake.ex.sway_val() >= 8, "sway after turn");
  for (let t = 16; t < 400 && snake.ex.is_alive(); t += 8) {
    snake.advanceMs(128);
    snake.ex.frame(t, 0);
  }
  assert.equal(snake.ex.is_alive(), 0);
  assert.ok(snake.beeps.some(([f]) => f === 196), "death beep");
});

const pup = await load("templeos-paw/wasm/puppygirl.wasm");
check("puppygirl moves right, lives intact, palette only", () => {
  pup.ex.main();
  const x0 = pup.ex.get_pup_x();
  pup.pixels.clear();
  pup.ex.frame(1, 4);
  assert.equal(pup.ex.get_pup_x(), x0 + 1);
  assert.equal(pup.ex.get_lives(), 3);
  assert.ok(pup.pixels.size > 500, "puppygirl drawn");
  for (const c of new Set(pup.pixels.values()))
    assert.ok(PALETTE.includes(c), "color " + c);
});


// ---- int[]/bool[] arrays (wasm/examples/arrays.paw) ----
// Same source compiles on x86-64; tests/wasm_arrays_parity.sh
// diffs native stdout against this log byte for byte.
const arrays = await load("wasm/examples/arrays.wasm");
check("array null global len is 0, push on null traps", () => {
  assert.equal(arrays.ex.null_len(), 0);
  assert.throws(() => arrays.ex.push_null(), WebAssembly.RuntimeError);
});
check("arrays main log matches x86-64 parity output", () => {
  assert.equal(arrays.ex.main(), 0);
  assert.deepEqual(arrays.log, ["arrays parity", "0", "18", "285",
    "4950100", "491", "4", "17", "30", "30", "30", "2", "40",
    "20", "10", "1", "paw!1", "1", "121", "20", "3", "80", "10",
    "paw!2", "2", "122", "4", "100", "5506", "paw!3", "3", "43",
    "1920", "40104", "labs!antler", "3", "52", "71", "110",
    "10", "10", "10", "0", "2130", "230", "21", "20", "-1",
    "310", "210", "31", "20", "0", "47", "3", "0", "11",
    "-3", "1", "20", "15", "-3", "0", "1", "2030120", "-42",
    "2000000000", "-2000000000", "24", "-24", "1", "0", "1",
    "0", "-5", "3", "1", "0", "-7", "-2000000000", "30",
    "-3", "1", "0", "-7", "2000000000", "35", "6", "1",
    "0", "0", "-294967296", "20", "10", "-3", "-5", "0",
    "1", "0", "-7", "131312", "3", "1", "4", "2", "2",
    "1", "1", "1", "0", "331312", "4", "0", "25", "0",
    "0", "0", "-1651507200", "351513", "2", "0", "5", "0",
    "0", "0", "0", "1", "151513", "5", "7", "5", "0",
    "1", "7", "2000000000", "0", "1", "591913", "232",
    "147", "50", "2", "3", "49", "0", "991952896",
    "-659554304", "17391913", "40", "21", "10", "2",
    "3", "7", "0", "-294967296", "1705032704",
    "-2147483648", "2391913", "5", "7", "5", "0",
    "1", "7", "1", "2000000000", "-2147483648",
    "-2147483648", "491913", "9", "7", "5", "1", "1",
    "7", "2000000000", "-2147483648", "-2147483648",
    "991913", "2", "7", "3", "0", "1", "7", "0",
    "2000000000", "-2147483648", "-2147483648",
    "191913", "1", "0", "2", "1", "0", "0", "2",
    "1", "1", "191913", "2", "0", "1", "0", "0", "0",
    "0", "0", "1", "91913", "1", "0", "2", "1", "0", "0",
    "0", "0", "1", "1", "101913", "3", "0", "1", "0", "0", "0",
    "0", "2", "0", "1", "1913", "20", "15", "3", "1", "1",
    "0", "42", "0", "2000000000", "-2147483648",
    "-2147483648", "1073741824", "2029920",
    "3", "2", "2", "4", "1", "0", "0", "42", "0",
    "2000000000", "-2147483648", "-2147483648",
    "2147483647", "2147483647", "-2147483648", "297053",
    "3", "5", "0", "7", "1", "0", "0", "0", "1",
    "1999999999", "0", "0", "-2147483648", "1",
    "2147483647", "197053",
    "24", "6", "24", "1", "0", "1", "42", "0",
    "2000000000", "0", "1410065408", "-2147483648", "0",
    "-2147483648", "0", "4497053",
    "2", "1", "3", "2", "1", "1", "0", "1", "2", "1", "1", "2", "2", "197053",
    "3", "3", "2", "2", "2", "0", "1", "2", "0", "1", "0", "2", "197053",
    "1", "1", "1", "1", "1", "0", "1", "1", "0", "1", "0", "1", "97053",
    "0", "1", "1", "1", "1", "-1", "0", "1", "-1", "0", "-1", "1", "97053",
    "2", "2", "2", "2", "2", "-1", "0", "3", "-1", "2", "-1", "2", "297053",
    "96", "25", "25", "30", "2", "3", "25", "0", "0", "-659554304",
    "1", "0", "0", "4397053",
    "4", "3", "3", "2", "0", "1", "5", "0", "1073741823",
    "1073741824", "-2147483648", "497053",
    "2", "0", "0", "1", "0", "0", "0", "0", "1073741823",
    "1073741824", "0", "97053",
    "2", "0", "0", "1", "0", "1", "0", "0", "0", "0",
    "1073741823", "1073741824", "0", "0", "97053",
    "2", "1", "0", "0", "3", "2381", "1"]);
});
check("array growth past cap 8 keeps every element", () =>
  assert.equal(arrays.ex.growth_sum(1000), 499500 * 1000 + 1000));
check("array aliasing, bool[], nested literal", () => {
  assert.equal(arrays.ex.alias_test(), 491);
  assert.equal(arrays.ex.bool_test(), 4);
  assert.equal(arrays.ex.nested_test(), 17);
});
check("pop removes last element, empty/null pop traps", () => {
  const fresh = arrays; // pop_test builds its own array each call
  assert.equal(fresh.ex.pop_bool(), 1);
  assert.equal(fresh.ex.pop_nested(), 121);
  assert.throws(() => arrays.ex.pop_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.pop_null(), WebAssembly.RuntimeError);
});
check("remove shifts left, oob/negative/null remove traps", () => {
  assert.equal(arrays.ex.remove_bool(), 2);
  assert.equal(arrays.ex.remove_nested(), 122);
  assert.throws(() => arrays.ex.remove_oob(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.remove_negative(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.remove_null(), WebAssembly.RuntimeError);
});
check("insert shifts right, append at len, oob/negative/null traps", () => {
  assert.equal(arrays.ex.insert_bool(), 3);
  assert.equal(arrays.ex.insert_nested(), 43);
  assert.equal(arrays.ex.insert_growth(), 1920);
  assert.throws(() => arrays.ex.insert_oob(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.insert_negative(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.insert_null(), WebAssembly.RuntimeError);
});
check("reverse in place, empty/single ok, null traps", () => {
  assert.equal(arrays.ex.reverse_bool(), 3);
  assert.equal(arrays.ex.reverse_nested(), 52);
  assert.equal(arrays.ex.reverse_empty_single(), 71);
  assert.throws(() => arrays.ex.reverse_null(), WebAssembly.RuntimeError);
});
check("contains word/string/bool/nested identity, empty false, null traps", () => {
  assert.equal(arrays.ex.contains_test(), 110);
  assert.equal(arrays.ex.contains_string(), 10);
  assert.equal(arrays.ex.contains_bool(), 10);
  assert.equal(arrays.ex.contains_nested(), 10);
  assert.equal(arrays.ex.contains_empty(), 0);
  assert.throws(() => arrays.ex.contains_null(), WebAssembly.RuntimeError);
});
check("index_of first/string/bool/nested identity, empty -1, null traps", () => {
  assert.equal(arrays.ex.index_of_test(), 2130);
  assert.equal(arrays.ex.index_of_string(), 230);
  assert.equal(arrays.ex.index_of_bool(), 21);
  assert.equal(arrays.ex.index_of_nested(), 20);
  assert.equal(arrays.ex.index_of_empty(), -1);
  assert.throws(() => arrays.ex.index_of_null(), WebAssembly.RuntimeError);
});
check("count matches/string/bool/nested identity, empty 0, null traps", () => {
  assert.equal(arrays.ex.count_test(), 310);
  assert.equal(arrays.ex.count_string(), 210);
  assert.equal(arrays.ex.count_bool(), 31);
  assert.equal(arrays.ex.count_nested(), 20);
  assert.equal(arrays.ex.count_empty(), 0);
  assert.throws(() => arrays.ex.count_null(), WebAssembly.RuntimeError);
});
check("sum int/bool, empty 0, null traps", () => {
  assert.equal(arrays.ex.sum_test(), 47);
  assert.equal(arrays.ex.sum_bool(), 3);
  assert.equal(arrays.ex.sum_empty(), 0);
  assert.throws(() => arrays.ex.sum_null(), WebAssembly.RuntimeError);
});
check("avg int trunc/bool, empty and null trap", () => {
  assert.equal(arrays.ex.avg_test(), 11);
  assert.equal(arrays.ex.avg_neg(), -3);
  assert.equal(arrays.ex.avg_bool(), 1);
  assert.throws(() => arrays.ex.avg_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.avg_null(), WebAssembly.RuntimeError);
});
check("median odd/even trunc/bool/no-mutate/big, empty and null trap", () => {
  assert.equal(arrays.ex.median_test(), 20);
  assert.equal(arrays.ex.median_even(), 15);
  assert.equal(arrays.ex.median_even_neg(), -3);
  assert.equal(arrays.ex.median_even_mixed(), 0);
  assert.equal(arrays.ex.median_bool(), 1);
  assert.equal(arrays.ex.median_no_mutate(), 2030120);
  assert.equal(arrays.ex.median_single(), -42);
  assert.equal(arrays.ex.median_big(), 2000000000);
  assert.equal(arrays.ex.median_big_neg(), -2000000000);
  assert.throws(() => arrays.ex.median_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.median_null(), WebAssembly.RuntimeError);
});
check("product int/negative/bool/empty/zero/wrap, null traps", () => {
  assert.equal(arrays.ex.product_test(), 24);
  assert.equal(arrays.ex.product_negative(), -24);
  assert.equal(arrays.ex.product_bool(), 1);
  assert.equal(arrays.ex.product_bool_false(), 0);
  assert.equal(arrays.ex.product_empty(), 1);
  assert.equal(arrays.ex.product_zero(), 0);
  assert.equal(arrays.ex.product_wrap(), 0);
  assert.throws(() => arrays.ex.product_null(), WebAssembly.RuntimeError);
});
check("min int/positive/bool/single/big, empty and null trap", () => {
  assert.equal(arrays.ex.min_test(), -5);
  assert.equal(arrays.ex.min_positive(), 3);
  assert.equal(arrays.ex.min_bool(), 1);
  assert.equal(arrays.ex.min_bool_false(), 0);
  assert.equal(arrays.ex.min_single(), -7);
  assert.equal(arrays.ex.min_big_neg(), -2000000000);
  assert.throws(() => arrays.ex.min_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.min_null(), WebAssembly.RuntimeError);
});
check("max int/negative/bool/single/big, empty and null trap", () => {
  assert.equal(arrays.ex.max_test(), 30);
  assert.equal(arrays.ex.max_negative(), -3);
  assert.equal(arrays.ex.max_bool(), 1);
  assert.equal(arrays.ex.max_bool_false(), 0);
  assert.equal(arrays.ex.max_single(), -7);
  assert.equal(arrays.ex.max_big(), 2000000000);
  assert.throws(() => arrays.ex.max_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.max_null(), WebAssembly.RuntimeError);
});
check("range int/negative/bool/single/big wrap, empty and null trap", () => {
  assert.equal(arrays.ex.range_test(), 35);
  assert.equal(arrays.ex.range_negative(), 6);
  assert.equal(arrays.ex.range_bool(), 1);
  assert.equal(arrays.ex.range_bool_same(), 0);
  assert.equal(arrays.ex.range_single(), 0);
  assert.equal(arrays.ex.range_big(), -294967296);
  assert.throws(() => arrays.ex.range_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.range_null(), WebAssembly.RuntimeError);
});
check("mode frequent/tie/negative/bool/single/orig, empty and null trap", () => {
  assert.equal(arrays.ex.mode_test(), 20);
  assert.equal(arrays.ex.mode_tie(), 10);
  assert.equal(arrays.ex.mode_negative(), -3);
  assert.equal(arrays.ex.mode_negative_tie(), -5);
  assert.equal(arrays.ex.mode_bool(), 0);
  assert.equal(arrays.ex.mode_bool_true(), 1);
  assert.equal(arrays.ex.mode_bool_tie(), 0);
  assert.equal(arrays.ex.mode_single(), -7);
  assert.equal(arrays.ex.mode_original(), 131312);
  assert.throws(() => arrays.ex.mode_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.mode_null(), WebAssembly.RuntimeError);
});
check("unique distinct/same/negative/bool/single/empty/orig, null trap", () => {
  assert.equal(arrays.ex.unique_test(), 3);
  assert.equal(arrays.ex.unique_all_same(), 1);
  assert.equal(arrays.ex.unique_all_distinct(), 4);
  assert.equal(arrays.ex.unique_negative(), 2);
  assert.equal(arrays.ex.unique_bool(), 2);
  assert.equal(arrays.ex.unique_bool_true(), 1);
  assert.equal(arrays.ex.unique_bool_false(), 1);
  assert.equal(arrays.ex.unique_single(), 1);
  assert.equal(arrays.ex.unique_empty(), 0);
  assert.equal(arrays.ex.unique_original(), 331312);
  assert.throws(() => arrays.ex.unique_null(), WebAssembly.RuntimeError);
});
check("variance population/same/negative/bool/single/big/orig, empty and null trap", () => {
  assert.equal(arrays.ex.variance_test(), 4);
  assert.equal(arrays.ex.variance_all_same(), 0);
  assert.equal(arrays.ex.variance_negative(), 25);
  assert.equal(arrays.ex.variance_bool(), 0);
  assert.equal(arrays.ex.variance_bool_same(), 0);
  assert.equal(arrays.ex.variance_single(), 0);
  assert.equal(arrays.ex.variance_big(), -1651507200);
  assert.equal(arrays.ex.variance_original(), 351513);
  assert.throws(() => arrays.ex.variance_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.variance_null(), WebAssembly.RuntimeError);
});
check("stddev population/same/negative/bool/single/big/floor/orig, empty and null trap", () => {
  assert.equal(arrays.ex.stddev_test(), 2);
  assert.equal(arrays.ex.stddev_all_same(), 0);
  assert.equal(arrays.ex.stddev_negative(), 5);
  assert.equal(arrays.ex.stddev_bool(), 0);
  assert.equal(arrays.ex.stddev_bool_same(), 0);
  assert.equal(arrays.ex.stddev_single(), 0);
  assert.equal(arrays.ex.stddev_big(), 0);
  assert.equal(arrays.ex.stddev_floor(), 1);
  assert.equal(arrays.ex.stddev_original(), 151513);
  assert.throws(() => arrays.ex.stddev_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.stddev_null(), WebAssembly.RuntimeError);
});
check("rms root-mean-square/same/negative/bool/single/big/wrap/floor/orig, empty and null trap", () => {
  assert.equal(arrays.ex.rms_test(), 5);
  assert.equal(arrays.ex.rms_all_same(), 7);
  assert.equal(arrays.ex.rms_negative(), 5);
  assert.equal(arrays.ex.rms_bool(), 0);
  assert.equal(arrays.ex.rms_bool_same(), 1);
  assert.equal(arrays.ex.rms_single(), 7);
  assert.equal(arrays.ex.rms_big(), 2000000000);
  assert.equal(arrays.ex.rms_big_wrap(), 0);
  assert.equal(arrays.ex.rms_floor(), 1);
  assert.equal(arrays.ex.rms_original(), 591913);
  assert.throws(() => arrays.ex.rms_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.rms_null(), WebAssembly.RuntimeError);
});
check("sumsq sum-of-squares/same/negative/bool/single/empty/big/wrap/orig, null trap", () => {
  assert.equal(arrays.ex.sumsq_test(), 232);
  assert.equal(arrays.ex.sumsq_all_same(), 147);
  assert.equal(arrays.ex.sumsq_negative(), 50);
  assert.equal(arrays.ex.sumsq_bool(), 2);
  assert.equal(arrays.ex.sumsq_bool_same(), 3);
  assert.equal(arrays.ex.sumsq_single(), 49);
  assert.equal(arrays.ex.sumsq_empty(), 0);
  assert.equal(arrays.ex.sumsq_big(), 991952896);
  assert.equal(arrays.ex.sumsq_big_wrap(), -659554304);
  assert.equal(arrays.ex.sumsq_original(), 17391913);
  assert.throws(() => arrays.ex.sumsq_null(), WebAssembly.RuntimeError);
});
check("sumabs sum-of-absolute-values/same/negative/bool/single/empty/big/wrap/int-min/orig, null trap", () => {
  assert.equal(arrays.ex.sumabs_test(), 40);
  assert.equal(arrays.ex.sumabs_all_same(), 21);
  assert.equal(arrays.ex.sumabs_negative(), 10);
  assert.equal(arrays.ex.sumabs_bool(), 2);
  assert.equal(arrays.ex.sumabs_bool_same(), 3);
  assert.equal(arrays.ex.sumabs_single(), 7);
  assert.equal(arrays.ex.sumabs_empty(), 0);
  assert.equal(arrays.ex.sumabs_big(), -294967296);
  assert.equal(arrays.ex.sumabs_big_wrap(), 1705032704);
  assert.equal(arrays.ex.sumabs_int_min(), -2147483648);
  assert.equal(arrays.ex.sumabs_original(), 2391913);
  assert.throws(() => arrays.ex.sumabs_null(), WebAssembly.RuntimeError);
});
check("meanabs mean-of-absolute-values/same/negative/bool/single/trunc/big/wrap/int-min/orig, empty/null trap", () => {
  assert.equal(arrays.ex.meanabs_test(), 5);
  assert.equal(arrays.ex.meanabs_all_same(), 7);
  assert.equal(arrays.ex.meanabs_negative(), 5);
  assert.equal(arrays.ex.meanabs_bool(), 0);
  assert.equal(arrays.ex.meanabs_bool_same(), 1);
  assert.equal(arrays.ex.meanabs_single(), 7);
  assert.equal(arrays.ex.meanabs_trunc(), 1);
  assert.equal(arrays.ex.meanabs_big(), 2000000000);
  assert.equal(arrays.ex.meanabs_big_wrap(), -2147483648);
  assert.equal(arrays.ex.meanabs_int_min(), -2147483648);
  assert.equal(arrays.ex.meanabs_original(), 491913);
  assert.throws(() => arrays.ex.meanabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.meanabs_null(), WebAssembly.RuntimeError);
});
check("maxabs maximum-absolute-value/same/negative/bool/single/big/wrap/int-min/orig, empty/null trap", () => {
  assert.equal(arrays.ex.maxabs_test(), 9);
  assert.equal(arrays.ex.maxabs_all_same(), 7);
  assert.equal(arrays.ex.maxabs_negative(), 5);
  assert.equal(arrays.ex.maxabs_bool(), 1);
  assert.equal(arrays.ex.maxabs_bool_same(), 1);
  assert.equal(arrays.ex.maxabs_single(), 7);
  assert.equal(arrays.ex.maxabs_big(), 2000000000);
  assert.equal(arrays.ex.maxabs_big_wrap(), -2147483648);
  assert.equal(arrays.ex.maxabs_int_min(), -2147483648);
  assert.equal(arrays.ex.maxabs_original(), 991913);
  assert.throws(() => arrays.ex.maxabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.maxabs_null(), WebAssembly.RuntimeError);
});
check("minabs minimum-absolute-value/same/negative/bool/single/zero/big/wrap/int-min/orig, empty/null trap", () => {
  assert.equal(arrays.ex.minabs_test(), 2);
  assert.equal(arrays.ex.minabs_all_same(), 7);
  assert.equal(arrays.ex.minabs_negative(), 3);
  assert.equal(arrays.ex.minabs_bool(), 0);
  assert.equal(arrays.ex.minabs_bool_same(), 1);
  assert.equal(arrays.ex.minabs_single(), 7);
  assert.equal(arrays.ex.minabs_zero(), 0);
  assert.equal(arrays.ex.minabs_big(), 2000000000);
  assert.equal(arrays.ex.minabs_big_wrap(), -2147483648);
  assert.equal(arrays.ex.minabs_int_min(), -2147483648);
  assert.equal(arrays.ex.minabs_original(), 191913);
  assert.throws(() => arrays.ex.minabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.minabs_null(), WebAssembly.RuntimeError);
});
check("argmin first-index/tie/negative/bool/single/zero/big/int-min/orig, empty/null trap", () => {
  assert.equal(arrays.ex.argmin_test(), 1);
  assert.equal(arrays.ex.argmin_all_same(), 0);
  assert.equal(arrays.ex.argmin_negative(), 2);
  assert.equal(arrays.ex.argmin_bool(), 1);
  assert.equal(arrays.ex.argmin_bool_same(), 0);
  assert.equal(arrays.ex.argmin_single(), 0);
  assert.equal(arrays.ex.argmin_zero(), 2);
  assert.equal(arrays.ex.argmin_big(), 1);
  assert.equal(arrays.ex.argmin_int_min(), 1);
  assert.equal(arrays.ex.argmin_original(), 191913);
  assert.throws(() => arrays.ex.argmin_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.argmin_null(), WebAssembly.RuntimeError);
});
check("argmax first-index/tie/negative/bool/single/zero/big/int-max/orig, empty/null trap", () => {
  assert.equal(arrays.ex.argmax_test(), 2);
  assert.equal(arrays.ex.argmax_all_same(), 0);
  assert.equal(arrays.ex.argmax_negative(), 1);
  assert.equal(arrays.ex.argmax_bool(), 0);
  assert.equal(arrays.ex.argmax_bool_same(), 0);
  assert.equal(arrays.ex.argmax_single(), 0);
  assert.equal(arrays.ex.argmax_zero(), 0);
  assert.equal(arrays.ex.argmax_big(), 0);
  assert.equal(arrays.ex.argmax_int_max(), 1);
  assert.equal(arrays.ex.argmax_original(), 91913);
  assert.throws(() => arrays.ex.argmax_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.argmax_null(), WebAssembly.RuntimeError);
});
check("argmaxabs first-index/tie/negative/bool/single/zero/big/int-max/int-min-beats-int-max/orig, empty/null trap", () => {
  assert.equal(arrays.ex.argmaxabs_test(), 1);
  assert.equal(arrays.ex.argmaxabs_all_same(), 0);
  assert.equal(arrays.ex.argmaxabs_negative(), 2);
  assert.equal(arrays.ex.argmaxabs_bool(), 1);
  assert.equal(arrays.ex.argmaxabs_bool_same(), 0);
  assert.equal(arrays.ex.argmaxabs_single(), 0);
  assert.equal(arrays.ex.argmaxabs_zero(), 0);
  assert.equal(arrays.ex.argmaxabs_big(), 0);
  assert.equal(arrays.ex.argmaxabs_int_max(), 1);
  assert.equal(arrays.ex.argmaxabs_int_min(), 1);
  assert.equal(arrays.ex.argmaxabs_original(), 101913);
  assert.throws(() => arrays.ex.argmaxabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.argmaxabs_null(), WebAssembly.RuntimeError);
});
check("argminabs first-index/tie/negative/bool/single/zero/big/int-max-beats-int-min/int-min-loses-to-zero/orig, empty/null trap", () => {
  assert.equal(arrays.ex.argminabs_test(), 3);
  assert.equal(arrays.ex.argminabs_all_same(), 0);
  assert.equal(arrays.ex.argminabs_negative(), 1);
  assert.equal(arrays.ex.argminabs_bool(), 0);
  assert.equal(arrays.ex.argminabs_bool_same(), 0);
  assert.equal(arrays.ex.argminabs_single(), 0);
  assert.equal(arrays.ex.argminabs_zero(), 0);
  assert.equal(arrays.ex.argminabs_big(), 2);
  assert.equal(arrays.ex.argminabs_int_max(), 0);
  assert.equal(arrays.ex.argminabs_int_min(), 1);
  assert.equal(arrays.ex.argminabs_original(), 1913);
  assert.throws(() => arrays.ex.argminabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.argminabs_null(), WebAssembly.RuntimeError);
});
check("medianabs odd/even-trunc/bool/single/zero/big/int-min-single-wrap/int-min-pair-wrap/int-min-zero/orig, empty/null trap", () => {
  assert.equal(arrays.ex.medianabs_test(), 20);
  assert.equal(arrays.ex.medianabs_even(), 15);
  assert.equal(arrays.ex.medianabs_even_trunc(), 3);
  assert.equal(arrays.ex.medianabs_even_mixed(), 1);
  assert.equal(arrays.ex.medianabs_bool(), 1);
  assert.equal(arrays.ex.medianabs_bool_even(), 0);
  assert.equal(arrays.ex.medianabs_single(), 42);
  assert.equal(arrays.ex.medianabs_zero(), 0);
  assert.equal(arrays.ex.medianabs_big(), 2000000000);
  assert.equal(arrays.ex.medianabs_int_min_single(), -2147483648);
  assert.equal(arrays.ex.medianabs_int_min_pair(), -2147483648);
  assert.equal(arrays.ex.medianabs_int_min_zero(), 1073741824);
  assert.equal(arrays.ex.medianabs_original(), 2029920);
  assert.throws(() => arrays.ex.medianabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.medianabs_null(), WebAssembly.RuntimeError);
});
check("modeabs basic/sign-merged/tie-smallest/tie-all/bool/bool-false/bool-tie/single/zero/big/int-min-single-wrap/int-min-pair/int-min-vs-int-max/int-min-tie/int-min-wins/orig, empty/null trap", () => {
  assert.equal(arrays.ex.modeabs_test(), 3);
  assert.equal(arrays.ex.modeabs_sign(), 2);
  assert.equal(arrays.ex.modeabs_tie(), 2);
  assert.equal(arrays.ex.modeabs_tie_all(), 4);
  assert.equal(arrays.ex.modeabs_bool(), 1);
  assert.equal(arrays.ex.modeabs_bool_false(), 0);
  assert.equal(arrays.ex.modeabs_bool_tie(), 0);
  assert.equal(arrays.ex.modeabs_single(), 42);
  assert.equal(arrays.ex.modeabs_zero(), 0);
  assert.equal(arrays.ex.modeabs_big(), 2000000000);
  assert.equal(arrays.ex.modeabs_int_min_single(), -2147483648);
  assert.equal(arrays.ex.modeabs_int_min_pair(), -2147483648);
  assert.equal(arrays.ex.modeabs_int_min_vs_int_max(), 2147483647);
  assert.equal(arrays.ex.modeabs_int_min_tie(), 2147483647);
  assert.equal(arrays.ex.modeabs_int_min_wins(), -2147483648);
  assert.equal(arrays.ex.modeabs_original(), 297053);
  assert.throws(() => arrays.ex.modeabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.modeabs_null(), WebAssembly.RuntimeError);
});
check("rangeabs basic/sign/same-abs/negative/bool/bool-true/bool-false/single/zero/big/int-min-single/int-min-pair/int-min-zero-wrap/int-min-vs-int-max/int-min-one/orig, empty/null trap", () => {
  assert.equal(arrays.ex.rangeabs_test(), 3);
  assert.equal(arrays.ex.rangeabs_sign(), 5);
  assert.equal(arrays.ex.rangeabs_same_abs(), 0);
  assert.equal(arrays.ex.rangeabs_negative(), 7);
  assert.equal(arrays.ex.rangeabs_bool(), 1);
  assert.equal(arrays.ex.rangeabs_bool_true(), 0);
  assert.equal(arrays.ex.rangeabs_bool_false(), 0);
  assert.equal(arrays.ex.rangeabs_single(), 0);
  assert.equal(arrays.ex.rangeabs_zero(), 1);
  assert.equal(arrays.ex.rangeabs_big(), 1999999999);
  assert.equal(arrays.ex.rangeabs_int_min_single(), 0);
  assert.equal(arrays.ex.rangeabs_int_min_pair(), 0);
  assert.equal(arrays.ex.rangeabs_int_min_zero(), -2147483648);
  assert.equal(arrays.ex.rangeabs_int_min_vs_int_max(), 1);
  assert.equal(arrays.ex.rangeabs_int_min_one(), 2147483647);
  assert.equal(arrays.ex.rangeabs_original(), 197053);
  assert.throws(() => arrays.ex.rangeabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.rangeabs_null(), WebAssembly.RuntimeError);
});
check("productabs basic/sign/negative/bool/bool-false/empty/single/zero/big/wrap/wrap-negative/int-min-single-wrap/int-min-pair/int-min-one/int-min-two/orig, null trap", () => {
  assert.equal(arrays.ex.productabs_test(), 24);
  assert.equal(arrays.ex.productabs_sign(), 6);
  assert.equal(arrays.ex.productabs_negative(), 24);
  assert.equal(arrays.ex.productabs_bool(), 1);
  assert.equal(arrays.ex.productabs_bool_false(), 0);
  assert.equal(arrays.ex.productabs_empty(), 1);
  assert.equal(arrays.ex.productabs_single(), 42);
  assert.equal(arrays.ex.productabs_zero(), 0);
  assert.equal(arrays.ex.productabs_big(), 2000000000);
  assert.equal(arrays.ex.productabs_wrap(), 0);
  assert.equal(arrays.ex.productabs_wrap_negative(), 1410065408);
  assert.equal(arrays.ex.productabs_int_min_single(), -2147483648);
  assert.equal(arrays.ex.productabs_int_min_pair(), 0);
  assert.equal(arrays.ex.productabs_int_min_one(), -2147483648);
  assert.equal(arrays.ex.productabs_int_min_two(), 0);
  assert.equal(arrays.ex.productabs_original(), 4497053);
  assert.throws(() => arrays.ex.productabs_null(), WebAssembly.RuntimeError);
});
check("uniqueabs basic/sign/negative/bool/bool-true/bool-false/empty/single/zero/int-min-single/int-min-pair/int-min-vs-int-max/int-min-vs-neg-int-max/orig, null trap", () => {
  assert.equal(arrays.ex.uniqueabs_test(), 2);
  assert.equal(arrays.ex.uniqueabs_sign(), 1);
  assert.equal(arrays.ex.uniqueabs_negative(), 3);
  assert.equal(arrays.ex.uniqueabs_bool(), 2);
  assert.equal(arrays.ex.uniqueabs_bool_true(), 1);
  assert.equal(arrays.ex.uniqueabs_bool_false(), 1);
  assert.equal(arrays.ex.uniqueabs_empty(), 0);
  assert.equal(arrays.ex.uniqueabs_single(), 1);
  assert.equal(arrays.ex.uniqueabs_zero(), 2);
  assert.equal(arrays.ex.uniqueabs_int_min_single(), 1);
  assert.equal(arrays.ex.uniqueabs_int_min_pair(), 1);
  assert.equal(arrays.ex.uniqueabs_int_min_vs_int_max(), 2);
  assert.equal(arrays.ex.uniqueabs_int_min_vs_neg_int_max(), 2);
  assert.equal(arrays.ex.uniqueabs_original(), 197053);
  assert.throws(() => arrays.ex.uniqueabs_null(), WebAssembly.RuntimeError);
});
check("countabs basic/sign/negative/bool/bool-false/empty/single/zero/no-match/int-min-match/int-min-vs-int-max/int-max-match/orig, null trap", () => {
  assert.equal(arrays.ex.countabs_test(), 3);
  assert.equal(arrays.ex.countabs_sign(), 3);
  assert.equal(arrays.ex.countabs_negative(), 2);
  assert.equal(arrays.ex.countabs_bool(), 2);
  assert.equal(arrays.ex.countabs_bool_false(), 2);
  assert.equal(arrays.ex.countabs_empty(), 0);
  assert.equal(arrays.ex.countabs_single(), 1);
  assert.equal(arrays.ex.countabs_zero(), 2);
  assert.equal(arrays.ex.countabs_no_match(), 0);
  assert.equal(arrays.ex.countabs_int_min_match(), 1);
  assert.equal(arrays.ex.countabs_int_min_vs_int_max(), 0);
  assert.equal(arrays.ex.countabs_int_max_match(), 2);
  assert.equal(arrays.ex.countabs_original(), 197053);
  assert.throws(() => arrays.ex.countabs_null(), WebAssembly.RuntimeError);
});
check("countgt signed threshold/bool/empty/int-max threshold", () => {
  assert.equal(arrays.ex.countgt_signed_negative(), 3);
  assert.equal(arrays.ex.countgt_bool(), 2);
  assert.equal(arrays.ex.countgt_empty(), 0);
  assert.equal(arrays.ex.countgt_int_max_threshold(), 0);
});
check("countlt thresholds/bool/empty/original/null trap", () => {
  assert.equal(arrays.ex.countlt_edges(), 2);
  assert.equal(arrays.ex.countlt_bool(), 1);
  assert.equal(arrays.ex.countlt_empty(), 0);
  assert.equal(arrays.ex.countlt_int_min_threshold(), 0);
  assert.equal(arrays.ex.countlt_int_max_threshold(), 3);
  assert.equal(arrays.ex.countlt_original(), 2381);
  assert.throws(() => arrays.ex.countlt_null(), WebAssembly.RuntimeError);
});
check("counteq thresholds/bool/empty/original/null trap", () => {
  assert.equal(arrays.ex.counteq_edges(), 1);
  assert.equal(arrays.ex.counteq_bool_true(), 2);
  assert.equal(arrays.ex.counteq_bool_false(), 1);
  assert.equal(arrays.ex.counteq_empty(), 0);
  assert.equal(arrays.ex.counteq_int_min(), 1);
  assert.equal(arrays.ex.counteq_int_max(), 1);
  assert.equal(arrays.ex.counteq_original(), 1421);
  assert.throws(() => arrays.ex.counteq_null(), WebAssembly.RuntimeError);
});
check("containsabs basic/sign/negative/bool/bool-false/empty/single/zero/no-match/int-min-match/int-min-vs-int-max/int-max-match/orig, null trap", () => {
  assert.equal(arrays.ex.containsabs_test(), 1);
  assert.equal(arrays.ex.containsabs_sign(), 1);
  assert.equal(arrays.ex.containsabs_negative(), 1);
  assert.equal(arrays.ex.containsabs_bool(), 1);
  assert.equal(arrays.ex.containsabs_bool_false(), 1);
  assert.equal(arrays.ex.containsabs_empty(), 0);
  assert.equal(arrays.ex.containsabs_single(), 1);
  assert.equal(arrays.ex.containsabs_zero(), 1);
  assert.equal(arrays.ex.containsabs_no_match(), 0);
  assert.equal(arrays.ex.containsabs_int_min_match(), 1);
  assert.equal(arrays.ex.containsabs_int_min_vs_int_max(), 0);
  assert.equal(arrays.ex.containsabs_int_max_match(), 1);
  assert.equal(arrays.ex.containsabs_original(), 97053);
  assert.throws(() => arrays.ex.containsabs_null(), WebAssembly.RuntimeError);
});
check("indexofabs basic/sign/negative/bool/bool-false/empty/single/zero/no-match/int-min-match/int-min-vs-int-max/int-max-match/orig, null trap", () => {
  assert.equal(arrays.ex.indexofabs_test(), 0);
  assert.equal(arrays.ex.indexofabs_sign(), 1);
  assert.equal(arrays.ex.indexofabs_negative(), 1);
  assert.equal(arrays.ex.indexofabs_bool(), 1);
  assert.equal(arrays.ex.indexofabs_bool_false(), 1);
  assert.equal(arrays.ex.indexofabs_empty(), -1);
  assert.equal(arrays.ex.indexofabs_single(), 0);
  assert.equal(arrays.ex.indexofabs_zero(), 1);
  assert.equal(arrays.ex.indexofabs_no_match(), -1);
  assert.equal(arrays.ex.indexofabs_int_min_match(), 0);
  assert.equal(arrays.ex.indexofabs_int_min_vs_int_max(), -1);
  assert.equal(arrays.ex.indexofabs_int_max_match(), 1);
  assert.equal(arrays.ex.indexofabs_original(), 97053);
  assert.throws(() => arrays.ex.indexofabs_null(), WebAssembly.RuntimeError);
});
check("lastindexofabs basic/sign/negative/bool/bool-false/empty/single/zero/no-match/int-min-match/int-min-vs-int-max/int-max-match/orig, null trap", () => {
  assert.equal(arrays.ex.lastindexofabs_test(), 2);
  assert.equal(arrays.ex.lastindexofabs_sign(), 2);
  assert.equal(arrays.ex.lastindexofabs_negative(), 2);
  assert.equal(arrays.ex.lastindexofabs_bool(), 2);
  assert.equal(arrays.ex.lastindexofabs_bool_false(), 2);
  assert.equal(arrays.ex.lastindexofabs_empty(), -1);
  assert.equal(arrays.ex.lastindexofabs_single(), 0);
  assert.equal(arrays.ex.lastindexofabs_zero(), 3);
  assert.equal(arrays.ex.lastindexofabs_no_match(), -1);
  assert.equal(arrays.ex.lastindexofabs_int_min_match(), 2);
  assert.equal(arrays.ex.lastindexofabs_int_min_vs_int_max(), -1);
  assert.equal(arrays.ex.lastindexofabs_int_max_match(), 2);
  assert.equal(arrays.ex.lastindexofabs_original(), 297053);
  assert.throws(() => arrays.ex.lastindexofabs_null(), WebAssembly.RuntimeError);
});
check("varianceabs basic/sign/negative/bool/bool-same/single/int-max/int-min/orig, empty and null trap", () => {
  assert.equal(arrays.ex.varianceabs_test(), 8);
  assert.equal(arrays.ex.varianceabs_sign(), 0);
  assert.equal(arrays.ex.varianceabs_negative(), 1);
  assert.equal(arrays.ex.varianceabs_bool(), 0);
  assert.equal(arrays.ex.varianceabs_bool_same(), 0);
  assert.equal(arrays.ex.varianceabs_single(), 0);
  assert.equal(arrays.ex.varianceabs_int_max(), -1073741824);
  assert.equal(arrays.ex.varianceabs_int_min(), 0);
  assert.equal(arrays.ex.varianceabs_original(), 97053);
  assert.throws(() => arrays.ex.varianceabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.varianceabs_null(), WebAssembly.RuntimeError);
});
check("stddevabs basic/sign/negative/bool/bool-same/single/floor/zero-four/zero-two/int-max/int-min/orig, empty and null trap", () => {
  assert.equal(arrays.ex.stddevabs_test(), 2);
  assert.equal(arrays.ex.stddevabs_sign(), 0);
  assert.equal(arrays.ex.stddevabs_negative(), 1);
  assert.equal(arrays.ex.stddevabs_bool(), 0);
  assert.equal(arrays.ex.stddevabs_bool_same(), 0);
  assert.equal(arrays.ex.stddevabs_single(), 0);
  assert.equal(arrays.ex.stddevabs_floor(), 1);
  assert.equal(arrays.ex.stddevabs_zero_four(), 2);
  assert.equal(arrays.ex.stddevabs_zero_two(), 1);
  assert.equal(arrays.ex.stddevabs_int_max(), 0);
  assert.equal(arrays.ex.stddevabs_int_min(), 0);
  assert.equal(arrays.ex.stddevabs_original(), 97053);
  assert.throws(() => arrays.ex.stddevabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.stddevabs_null(), WebAssembly.RuntimeError);
});
check("rmsabs basic/sign/positive/negative/bool/bool-same/single/floor/zero/big-wrap/int-max/int-min/int-min-single/orig, empty and null trap", () => {
  assert.equal(arrays.ex.rmsabs_test(), 4);
  assert.equal(arrays.ex.rmsabs_sign(), 3);
  assert.equal(arrays.ex.rmsabs_positive(), 3);
  assert.equal(arrays.ex.rmsabs_negative(), 2);
  assert.equal(arrays.ex.rmsabs_bool(), 0);
  assert.equal(arrays.ex.rmsabs_bool_same(), 1);
  assert.equal(arrays.ex.rmsabs_single(), 5);
  assert.equal(arrays.ex.rmsabs_floor(), 1);
  assert.equal(arrays.ex.rmsabs_zero(), 0);
  assert.equal(arrays.ex.rmsabs_big_wrap(), 0);
  assert.equal(arrays.ex.rmsabs_int_max(), 1518500249);
  assert.equal(arrays.ex.rmsabs_int_min(), 1518500249);
  assert.equal(arrays.ex.rmsabs_int_min_single(), -2147483648);
  assert.equal(arrays.ex.rmsabs_original(), 397053);
  assert.throws(() => arrays.ex.rmsabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.rmsabs_null(), WebAssembly.RuntimeError);
});
check("sumsqabs basic/sign/positive/negative/bool/bool-same/single/zero/empty/big-wrap/int-max/int-min/int-min-single/orig, null trap", () => {
  assert.equal(arrays.ex.sumsqabs_test(), 96);
  assert.equal(arrays.ex.sumsqabs_sign(), 25);
  assert.equal(arrays.ex.sumsqabs_positive(), 25);
  assert.equal(arrays.ex.sumsqabs_negative(), 30);
  assert.equal(arrays.ex.sumsqabs_bool(), 2);
  assert.equal(arrays.ex.sumsqabs_bool_same(), 3);
  assert.equal(arrays.ex.sumsqabs_single(), 25);
  assert.equal(arrays.ex.sumsqabs_zero(), 0);
  assert.equal(arrays.ex.sumsqabs_empty(), 0);
  assert.equal(arrays.ex.sumsqabs_big_wrap(), -659554304);
  assert.equal(arrays.ex.sumsqabs_int_max(), 1);
  assert.equal(arrays.ex.sumsqabs_int_min(), 0);
  assert.equal(arrays.ex.sumsqabs_int_min_single(), 0);
  assert.equal(arrays.ex.sumsqabs_original(), 4397053);
  assert.throws(() => arrays.ex.sumsqabs_null(), WebAssembly.RuntimeError);
});
check("midrangeabs basic/sign/positive/negative/bool/bool-same/single/zero/int-max/int-min/int-min-single/orig, empty/null trap", () => {
  assert.equal(arrays.ex.midrangeabs_test(), 4);
  assert.equal(arrays.ex.midrangeabs_sign(), 3);
  assert.equal(arrays.ex.midrangeabs_positive(), 3);
  assert.equal(arrays.ex.midrangeabs_negative(), 2);
  assert.equal(arrays.ex.midrangeabs_bool(), 0);
  assert.equal(arrays.ex.midrangeabs_bool_same(), 1);
  assert.equal(arrays.ex.midrangeabs_single(), 5);
  assert.equal(arrays.ex.midrangeabs_zero(), 0);
  assert.equal(arrays.ex.midrangeabs_int_max(), 1073741823);
  assert.equal(arrays.ex.midrangeabs_int_min(), 1073741824);
  assert.equal(arrays.ex.midrangeabs_int_min_single(), -2147483648);
  assert.equal(arrays.ex.midrangeabs_original(), 497053);
  assert.throws(() => arrays.ex.midrangeabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.midrangeabs_null(), WebAssembly.RuntimeError);
});
check("meandevabs basic/sign/positive/negative/bool/bool-same/single/zero/int-max/int-min/int-min-single/orig, empty/null trap", () => {
  assert.equal(arrays.ex.meandevabs_test(), 2);
  assert.equal(arrays.ex.meandevabs_sign(), 0);
  assert.equal(arrays.ex.meandevabs_positive(), 0);
  assert.equal(arrays.ex.meandevabs_negative(), 1);
  assert.equal(arrays.ex.meandevabs_bool(), 0);
  assert.equal(arrays.ex.meandevabs_bool_same(), 0);
  assert.equal(arrays.ex.meandevabs_single(), 0);
  assert.equal(arrays.ex.meandevabs_zero(), 0);
  assert.equal(arrays.ex.meandevabs_int_max(), 1073741823);
  assert.equal(arrays.ex.meandevabs_int_min(), 1073741824);
  assert.equal(arrays.ex.meandevabs_int_min_single(), 0);
  assert.equal(arrays.ex.meandevabs_original(), 97053);
  assert.throws(() => arrays.ex.meandevabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.meandevabs_null(), WebAssembly.RuntimeError);
});
check("madabs basic/sign/positive/negative/outlier/even-trunc/bool/bool-same/single/zero/int-max/int-min/int-min-single/int-min-pair/orig, empty/null trap", () => {
  assert.equal(arrays.ex.madabs_test(), 2);
  assert.equal(arrays.ex.madabs_sign(), 0);
  assert.equal(arrays.ex.madabs_positive(), 0);
  assert.equal(arrays.ex.madabs_negative(), 1);
  assert.equal(arrays.ex.madabs_outlier(), 0);
  assert.equal(arrays.ex.madabs_even_trunc(), 1);
  assert.equal(arrays.ex.madabs_bool(), 0);
  assert.equal(arrays.ex.madabs_bool_same(), 0);
  assert.equal(arrays.ex.madabs_single(), 0);
  assert.equal(arrays.ex.madabs_zero(), 0);
  assert.equal(arrays.ex.madabs_int_max(), 1073741823);
  assert.equal(arrays.ex.madabs_int_min(), 1073741824);
  assert.equal(arrays.ex.madabs_int_min_single(), 0);
  assert.equal(arrays.ex.madabs_int_min_pair(), 0);
  assert.equal(arrays.ex.madabs_original(), 97053);
  assert.throws(() => arrays.ex.madabs_empty(), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.madabs_null(), WebAssembly.RuntimeError);
});
check("array bounds trap like the x86-64 panic", () => {
  assert.equal(arrays.ex.get_at(0), 10);
  assert.throws(() => arrays.ex.get_at(3), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.get_at(-1), WebAssembly.RuntimeError);
  assert.throws(() => arrays.ex.set_oob(), WebAssembly.RuntimeError);
});

// ---- strings + string[] (wasm/examples/strings.paw) ----
// Same source compiles on x86-64; tests/wasm_strings_parity.sh
// diffs native stdout against this log byte for byte.
const strings = await load("wasm/examples/strings.wasm");
check("strings main log matches x86-64 parity output", () => {
  assert.equal(strings.ex.main(), 0);
  assert.deepEqual(strings.log, ["strings parity", "<>", "<>", "<pieczątka>",
    "<a b>", "< pies >", "<>", "hi paw!",
    "hi debil i pedal!", "110", "", "antler/paw/labs", "one,two!",
    "z-b-c:3", "10", "98", "99", "world", "end", "AB", "0",
    "0 -42 2000000000", "-123", "60:abcd:gh", "3:a::b,c", "1", "3",
    "<>", "::oak::paw::", "abc",
    "eq ok", "3", "3"]);
});
check("string null reads as empty, concat with null", () => {
  assert.equal(strings.ex.null_test(), 110);
});
check("string bounds trap like the x86-64 panic", () => {
  assert.throws(() => strings.ex.char_oob(), WebAssembly.RuntimeError);
  assert.throws(() => strings.ex.substr_oob(), WebAssembly.RuntimeError);
  assert.throws(() => strings.ex.chr_oob(), WebAssembly.RuntimeError);
});

// ---- nested arrays (wasm/examples/nested.paw) ----
// Same source compiles on x86-64; tests/wasm_nested_parity.sh
// diffs native stdout against this log byte for byte.
const nested = await load("wasm/examples/nested.wasm");
const nestedFresh = await load("wasm/examples/nested.wasm");
check("nested main log matches x86-64 parity output", () => {
  assert.equal(nested.ex.main(), 0);
  assert.deepEqual(nested.log, ["nested parity", "0", "15", "210",
    "84", "33", "283", "84", "antler paw! labs dao orgia:3", "c1",
    "4", "39", "15", "1"]);
});
check("nested aliasing, empty rows, string[][] and bool[][]", () => {
  assert.equal(nested.ex.alias_test(), 283);
  assert.equal(nested.ex.empty_test(), 84);
  // string return is a NUL-terminated pointer into linear memory
  const ptr = nested.ex.words_test();
  const bytes = new Uint8Array(nested.memory().buffer, ptr, 64);
  const end = bytes.indexOf(0);
  assert.equal(new TextDecoder().decode(bytes.subarray(0, end)),
    "antler paw! labs dao orgia:3");
  assert.equal(nested.ex.bool_test(), 4);
  assert.equal(nested.ex.deep_test(), 39);
  assert.equal(nested.ex.literal_clobber_test(), 15);
});
check("nested bounds trap at every level like the panic", () => {
  // fresh instance: global int[][] is still null, len 0
  assert.equal(nestedFresh.ex.null_len(), 0);
  assert.throws(() => nested.ex.outer_oob(),
    WebAssembly.RuntimeError);
  assert.throws(() => nested.ex.inner_oob(),
    WebAssembly.RuntimeError);
  assert.throws(() => nested.ex.inner_set_oob(),
    WebAssembly.RuntimeError);
});


// ---- host env/args/write_stdout (wasm/examples/hostenv.paw) ----
// Same source compiles on x86-64; tests/wasm_hostenv_parity.sh
// diffs native stdout against wasm stdout byte for byte. Imports
// are emitted only when used, so older hosts still load the
// other modules above (9 imports, no env/arg/write_stdout).
const hostenv = await load("wasm/examples/hostenv.wasm");
check("hostenv main log matches x86-64 parity output", () => {
  assert.equal(hostenv.ex.main(), 0);
  assert.deepEqual(hostenv.log, ["hostenv parity", "orgia-67", "[]",
    "fallback", "3", "alpha", "beta", "[][]", "alpha-orgia-67",
    "", "8"]);
});
check("write_stdout adds no newline, raw bytes in order", () => {
  assert.deepEqual(hostenv.raw, ["raw:", "beta", "!"]);
});
check("env/arg imports only in modules that use them", () => {
  const names = (path) => WebAssembly.Module.imports(
    new WebAssembly.Module(readFileSync(path))).map((i) => i.name);
  assert.ok(names("wasm/examples/hostenv.wasm").includes("env_len"));
  assert.ok(names("wasm/examples/hostenv.wasm").includes("arg_copy"));
  assert.ok(!names("templeos-paw/wasm/templeos.wasm")
    .includes("env_len"));
  assert.equal(names("templeos-paw/wasm/templeos.wasm").length, 9);
});

// ---- stdin read_line/read_bytes/stdin_eof (stdin.paw) ----
// Same source compiles on x86-64; tests/wasm_stdin_parity.sh
// diffs native stdout against wasm stdout byte for byte on the
// exact input bytes STDIN_INPUT above.
const stdin = await load("wasm/examples/stdin.wasm");
check("stdin main log matches x86-64 parity output", () => {
  assert.equal(stdin.ex.main(), 0);
  assert.deepEqual(stdin.log, ["stdin parity", "hello paw", "[]",
    "0", "abc", "[]", "0", "XYZrest", "tail", "1", "[]", "1", "0"]);
});
const stdinNeg = await load("wasm/examples/stdin.wasm");
check("read_bytes(-1) traps and consumes no input", () => {
  assert.throws(() => stdinNeg.ex.neg_bytes(),
    WebAssembly.RuntimeError);
  assert.equal(stdinNeg.ex.main(), 0);
  assert.equal(stdinNeg.log[1], "hello paw");
});
const stdinLyingBytes = await load("wasm/examples/stdin.wasm", 67, {
  stdin_read_bytes_len: (count) => count + 1,
});
const stdinLyingLine = await load("wasm/examples/stdin.wasm", 67, {
  stdin_read_line_len: () => -1,
});
check("host length outside bounds traps before any copy", () => {
  assert.throws(() => stdinLyingBytes.ex.main(),
    WebAssembly.RuntimeError);
  assert.throws(() => stdinLyingLine.ex.main(),
    WebAssembly.RuntimeError);
});
check("stdin imports only in modules that use them", () => {
  const names = (path) => WebAssembly.Module.imports(
    new WebAssembly.Module(readFileSync(path))).map((i) => i.name);
  assert.ok(names("wasm/examples/stdin.wasm")
    .includes("stdin_read_line_len"));
  assert.ok(names("wasm/examples/stdin.wasm")
    .includes("stdin_copy"));
  assert.ok(!names("templeos-paw/wasm/templeos.wasm")
    .includes("stdin_copy"));
  assert.equal(names("templeos-paw/wasm/templeos.wasm").length, 9);
});

// ---- files read_file/write_file/exec (files.paw) ----
// Same source compiles on x86-64; tests/wasm_files_parity.sh
// diffs native stdout and leftover files against wasm on a real
// filesystem and shell. Here the fake FS/shell above mirror it.
const filesEx = await load("wasm/examples/files.wasm");
check("files main log matches x86-64 parity output", () => {
  assert.equal(filesEx.ex.main(), 0);
  assert.deepEqual(filesEx.log, ["files parity", "0",
    "hello paw\nsecond", "16", "0", "[]", "1", "1", "0", "1",
    "67", "0", "0", "orgia-67", "0", "orgia-67!"]);
  assert.equal(filesEx.files.get("paw-out.txt"), "");
  assert.equal(filesEx.files.get("paw-final.txt"), "orgia-67!");
  assert.deepEqual(filesEx.execCalls, ["true", "false",
    "exit 67", "", "printf orgia-67 > paw-exec.txt"]);
});
check("read_file missing/null traps, write_file null path is 1", () => {
  assert.throws(() => filesEx.ex.read_missing(),
    WebAssembly.RuntimeError);
  assert.throws(() => filesEx.ex.read_null(),
    WebAssembly.RuntimeError);
  assert.equal(filesEx.ex.write_null_path(), 1);
});
const filesLyingRead = await load("wasm/examples/files.wasm", 67, {
  file_read_len: () => 999999,
});
const filesLyingWrite = await load("wasm/examples/files.wasm", 67, {
  file_write: () => 67,
});
const filesLyingExec = await load("wasm/examples/files.wasm", 67, {
  exec: () => 999,
});
check("lying host: huge file length and bad exec code trap, " +
      "write code normalized to 1", () => {
  assert.throws(() => filesLyingRead.ex.read_missing(),
    WebAssembly.RuntimeError);
  assert.throws(() => filesLyingExec.ex.exec_probe(),
    WebAssembly.RuntimeError);
  assert.equal(filesLyingWrite.ex.write_probe(), 1);
});
check("file/exec imports only in modules that use them", () => {
  const names = (path) => WebAssembly.Module.imports(
    new WebAssembly.Module(readFileSync(path))).map((i) => i.name);
  assert.ok(names("wasm/examples/files.wasm")
    .includes("file_read_len"));
  assert.ok(names("wasm/examples/files.wasm").includes("exec"));
  assert.ok(!names("templeos-paw/wasm/templeos.wasm")
    .includes("file_copy"));
  assert.equal(names("templeos-paw/wasm/templeos.wasm").length, 9);
});

console.log(`wasm tests: ${passed}/${passed} passed`);
