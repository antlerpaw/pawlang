// PawLang -> WAT -> wasm pilot tests. Run after wasm/build.sh.
import { readFileSync } from "node:fs";
import assert from "node:assert";

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("ok - " + name);
}

async function load(path, seed = 67) {
  const log = [];
  const pixels = new Map();
  let state = seed;
  let memory = null;
  const env = {
    print_i32: (v) => log.push(String(v)),
    print_str: (ptr, len) => {
      const bytes = new Uint8Array(memory.buffer, ptr, len);
      log.push(new TextDecoder().decode(bytes));
    },
    fb_pixel: (x, y, color) => pixels.set(x + "," + y, color),
    fb_clear: () => pixels.clear(),
    key_poll: () => 0,
    rand_below: (n) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state % n;
    },
  };
  const { instance } = await WebAssembly.instantiate(
    readFileSync(path), { env });
  memory = instance.exports.memory;
  return { ex: instance.exports, log, pixels };
}

const fib = await load("wasm/examples/fib.wasm");
check("fib main returns fib(10)=55", () => assert.equal(fib.ex.main(), 55));
check("fib print log", () =>
  assert.deepEqual(fib.log,
    ["hello from PawLang wasm", "610", "5050", "82"]));
check("fib exported recursion", () => assert.equal(fib.ex.fib(15), 610));
check("sum_to while+&&", () => assert.equal(fib.ex.sum_to(100), 5050));

const temple = await load("templeos-paw/wasm/templeos.wasm");
check("templeos main boots", () => {
  assert.equal(temple.ex.main(), 0);
  assert.ok(temple.log[0].includes("TempleOS Paw"));
  assert.ok(temple.pixels.size > 5000, "paw drawn: " + temple.pixels.size);
});
check("templeos frame selects snake with key 1", () =>
  assert.equal(temple.ex.frame(0, 49), 1));
check("templeos frame selects puppygirl with key 2", () =>
  assert.equal(temple.ex.frame(12, 50), 2));

const snake = await load("templeos-paw/wasm/snake.wasm");
check("snake init and step right", () => {
  snake.ex.main();
  const x0 = snake.ex.get_head_x();
  snake.ex.frame(0, 0); // tick 0 steps
  assert.equal(snake.ex.get_head_x(), x0 + 1);
  assert.equal(snake.ex.is_alive(), 1);
  assert.ok(snake.pixels.size > 500, "snake drawn");
});
check("snake turns up and dies on wall eventually", () => {
  snake.ex.frame(8, 1);
  for (let t = 16; t < 400 && snake.ex.is_alive(); t += 8) {
    snake.ex.frame(t, 0);
  }
  assert.equal(snake.ex.is_alive(), 0);
});

const pup = await load("templeos-paw/wasm/puppygirl.wasm");
check("puppygirl moves right, lives intact", () => {
  pup.ex.main();
  const x0 = pup.ex.get_pup_x();
  pup.ex.frame(1, 4);
  assert.equal(pup.ex.get_pup_x(), x0 + 1);
  assert.equal(pup.ex.get_lives(), 3);
  assert.ok(pup.pixels.size > 500, "puppygirl drawn");
});

console.log(`wasm tests: ${passed}/${passed} passed`);
