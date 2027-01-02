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
| 0 | Bootstrap compiler in C | `bootstrap/pawc.c` |
| 1 | **Main compiler, written in PawLang**, compiled by stage 0 | `compiler/pawc.paw` |
| 2 | Stage 1 compiling itself | byte-identical assembly to stage 1 (verified fixed point) |

The installed `pawc` is stage 1. New language features land in
`compiler/pawc.paw` first; `bootstrap/pawc.c` is then kept in sync
just enough to bootstrap it. The small C runtime linked into every
program lives in `runtime/runtime.c`.

[Kompilator natywny i pakiety (PL)](docs/NATIVE.md#pl) ·
[Native compiler and packages (EN)](docs/NATIVE.md#en)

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
  `string[]`, `bool[]`, nested too (`int[][]`, `string[][]`,
  `int[][][]`, any depth; dynamic, bounds-checked at every
  level; string indexing and `char_at` are bounds-checked too,
  see Memory safety).
- Functions: `fn name(a: int, b: string) -> int { ... }`,
  recursion, up to 6 arguments.
- Control flow: `if` / `else`, `while`, `return`.
- Operators: `+ - * / %`, comparisons, `&&`, `||` (short-circuit),
  `!`, unary `-`. `+` concatenates strings, `==` compares them.
- Globals with constant initializers; locals with `let x: int = 0;`.
- Builtins: `print`, `say`, `task`, `spawn`, `len`, `push`, `pop`
  (removes and returns the last array element), `remove(arr, i)`
  (removes and returns element `i`, shifting later elements
  left); both have the element type, so `pop`/`remove` on
  `string[]` is a `string` and on `int[][]` an `int[]`,
  `insert(arr, i, value)` (inserts at `i`, shifting later
  elements right; `i == len(arr)` appends, `i` outside
  `0..len(arr)` or a null array panics), `reverse(arr)`
  (reverses in place, any element type; empty and
  single-element arrays are no-ops, a null array panics),
  `sort(arr)` (sorts an `int[]` or `bool[]` in place in
  ascending numeric order; empty arrays are no-ops, a null
  array panics, and other element types are rejected),
  `contains(arr, value)` (returns `bool`; membership test,
  `string[]` compares contents like `==`, other element
  types compare by value and nested arrays by identity;
  empty is `false`, a null array panics),
  `index_of(arr, value)` (returns `int`; first matching index
  or `-1`, same equality as `contains`; empty is `-1`,
  a null array panics),
  `count(arr, value)` (returns `int`; number of matching
  elements, same equality as `contains`; empty is `0`,
  a null array panics),
  `sum(arr)` (returns `int`; total of an `int[]`, and of a
  `bool[]` counting `true` as `1`; empty is `0`, a null
  array panics),
  `avg(arr)` (returns `int`; mean of an `int[]`/`bool[]`
  like `sum`, integer division truncating toward zero;
  empty and null arrays panic),
  `median(arr)` (returns `int`; middle value of an
  `int[]`/`bool[]` like `sum`, even length is the truncating
  mean of the two middle values, the original array is not
  reordered; empty and null arrays panic),
  `product(arr)` (returns `int`; product of an `int[]`, and
  of a `bool[]` counting `true` as `1` and `false` as `0`, so
  any `false` or `0` zeroes it; empty is `1`, a null array
  panics, overflow wraps),
  `min(arr)` (returns `int`; smallest element of an `int[]`,
  and of a `bool[]` counting `true` as `1` and `false` as
  `0`, so it is `0` if any element is `false`, else `1`;
  empty and null arrays panic),
  `max(arr)` (returns `int`; largest element of an `int[]`,
  and of a `bool[]` counting `true` as `1` and `false` as
  `0`, so it is `1` if any element is `true`, else `0`;
  empty and null arrays panic),
  `range(arr)` (returns `int`; largest minus smallest
  element of an `int[]`, and of a `bool[]` counting `true`
  as `1` and `false` as `0`, so it is `1` for a mixed
  `bool[]`, else `0`; empty and null arrays panic,
  overflow wraps),
  `mode(arr)` (returns `int`; most frequent element of an
  `int[]`, and of a `bool[]` counting `true` as `1` and
  `false` as `0`; a tie resolves to the smallest value
  among the most frequent, the original array is not
  reordered; empty and null arrays panic),
  `unique(arr)` (returns `int`; number of distinct
  elements of an `int[]`, and of a `bool[]` counting
  `true` as `1` and `false` as `0`, so at most `2`; the
  original array is not reordered; empty is `0`, a null
  array panics),
  `variance(arr)` (returns `int`; population variance of
  an `int[]`, and of a `bool[]` counting `true` as `1` and
  `false` as `0`, by the exact formula
  `(n*sum(x*x) - sum(x)^2) / (n*n)` with division
  truncating toward zero, so a mixed `bool[]` is `0`; the
  original array is not reordered; `i64` intermediates
  wrap identically on native and wasm and the result
  wraps in `i32`; empty and null arrays panic),
  `stddev(arr)` (returns `int`; population standard
  deviation of an `int[]`, and of a `bool[]` counting
  `true` as `1` and `false` as `0`, as the integer floor
  square root of `variance(arr)`, so it is `0` when the
  variance is `0` or wraps negative on a big array; the
  original array is not reordered; empty and null arrays
  panic),
  `rms(arr)` (returns `int`; root mean square of an
  `int[]`, and of a `bool[]` counting `true` as `1` and
  `false` as `0`, as the integer floor square root of
  `sum(x*x)/n` with division truncating toward zero, so
  it is `0` when the mean of squares is `0` or wraps
  negative on a big array; the original array is not
  reordered; `i64` intermediates wrap identically on
  native and wasm; empty and null arrays panic),
  `sumsq(arr)` (returns `int`; sum of squares of an
  `int[]`, and of a `bool[]` counting `true` as `1` and
  `false` as `0`, as `sum(x*x)`; the original array is
  not reordered; `i64` intermediates wrap identically on
  native and wasm and the result wraps in `i32`; empty
  is `0`, a null array panics),
  `sumabs(arr)` (returns `int`; sum of absolute values
  of an `int[]`, and of a `bool[]` counting `true` as
  `1` and `false` as `0`, as `sum(abs(x))`; the original
  array is not reordered; each element is widened to
  `i64` before `abs`, so `abs(INT_MIN)` is `2147483648`
  in the `i64` intermediate, `i64` intermediates wrap
  identically on native and wasm and the result wraps
  in `i32` (a lone `INT_MIN` gives `INT_MIN` back);
  empty is `0`, a null array panics),
  `meanabs(arr)` (returns `int`; mean of absolute values
  of an `int[]`, and of a `bool[]` counting `true` as
  `1` and `false` as `0`, as `sum(abs(x))/len` with
  division truncating toward zero; the original array is
  not reordered; each element is widened to `i64` before
  `abs`, so `abs(INT_MIN)` is `2147483648` in the `i64`
  intermediate, `i64` intermediates wrap identically on
  native and wasm (a total that wraps negative as signed
  `i64` still divides truncating toward zero, the same
  signed division on both backends) and the result wraps
  in `i32` (a lone `INT_MIN` gives `INT_MIN` back);
  empty and null arrays panic, like `avg`),
  `maxabs(arr)` (returns `int`; maximum absolute value
  of an `int[]`, and of a `bool[]` counting `true` as
  `1` and `false` as `0`, as `max(abs(x))`; the original
  array is not reordered; each element is widened to
  `i64` before `abs`, so `abs(INT_MIN)` is `2147483648`
  in the `i64` intermediate, identically on native and
  wasm, and the result wraps in `i32` (a lone `INT_MIN`
  gives `INT_MIN` back); empty and null arrays panic,
  like `avg`),
  `minabs(arr)` (returns `int`; minimum absolute value
  of an `int[]`, and of a `bool[]` counting `true` as
  `1` and `false` as `0`, as `min(abs(x))`; the original
  array is not reordered; each element is widened to
  `i64` before `abs`, so `abs(INT_MIN)` is `2147483648`
  in the `i64` intermediate, identically on native and
  wasm, and the result wraps in `i32` (a lone `INT_MIN`
  gives `INT_MIN` back); empty and null arrays panic,
  like `avg`),
  `argmin(arr)` (returns `int`; first index of the
  smallest element of an `int[]`, and of a `bool[]`
  counting `true` as `1` and `false` as `0`; ties keep
  the first index; the original array is not reordered;
  empty and null arrays panic, like `min`),
  `argmax(arr)` (returns `int`; first index of the
  largest element of an `int[]`, and of a `bool[]`
  counting `true` as `1` and `false` as `0`; ties keep
  the first index; the original array is not reordered;
  empty and null arrays panic, like `max`),
  `argmaxabs(arr)` (returns `int`; first index of the
  element with the largest absolute value of an `int[]`,
  and of a `bool[]` counting `true` as `1` and `false`
  as `0`; ties keep the first index; the original array
  is not reordered; each element is widened to `i64`
  before `abs`, so `abs(INT_MIN)` is `2147483648` in
  the `i64` intermediate, identically on native and
  wasm, and `INT_MIN` wins over `INT_MAX`; empty and
  null arrays panic, like `maxabs`),
  `argminabs(arr)` (returns `int`; first index of the
  element with the smallest absolute value of an
  `int[]`, and of a `bool[]` counting `true` as `1`
  and `false` as `0`; ties keep the first index; the
  original array is not reordered; each element is
  widened to `i64` before `abs`, so `abs(INT_MIN)` is
  `2147483648` in the `i64` intermediate, identically
  on native and wasm, so `INT_MIN` loses to `0` and
  `INT_MAX` wins over `INT_MIN`; empty and null
  arrays panic, like `minabs`),
  `medianabs(arr)` (returns `int`; median of the
  absolute values of an `int[]`, and of a `bool[]`
  counting `true` as `1` and `false` as `0`; odd
  length is the middle absolute value, even length is
  the truncating mean of the two middle absolute
  values; the original array is not reordered; each
  element is widened to `i64` before `abs`, so
  `abs(INT_MIN)` is `2147483648` in the `i64`
  intermediate, identically on native and wasm, the
  even mean is computed in `i64` and the result wraps
  in `i32` (a lone `INT_MIN` and `[INT_MIN, INT_MIN]`
  give `INT_MIN` back, `[INT_MIN, 0]` gives
  `1073741824`); empty and null arrays panic, like
  `median`),
  `modeabs(arr)` (returns `int`; most frequent
  absolute value of an `int[]`, and of a `bool[]`
  counting `true` as `1` and `false` as `0`, so `-3`
  and `3` count together and the result is the
  absolute value itself; a tie resolves to the
  smallest absolute value among the most frequent,
  like `mode`; the original array is not reordered;
  each element is widened to `i64` before `abs`, so
  `abs(INT_MIN)` is `2147483648` in the `i64`
  intermediate, identically on native and wasm, and
  the result wraps in `i32` (a lone `INT_MIN` gives
  `INT_MIN` back, and `[INT_MIN, INT_MAX]` gives
  `INT_MAX` because `2147483647` is the smaller
  absolute value); empty and null arrays panic, like
  `mode`),
  `rangeabs(arr)` (returns `int`; max absolute value
  minus min absolute value of an `int[]`, and of a
  `bool[]` counting `true` as `1` and `false` as `0`,
  like `range` over the absolute values, so a single
  element gives `0`; the original array is not
  reordered; each element is widened to `i64` before
  `abs`, so `abs(INT_MIN)` is `2147483648` in the
  `i64` intermediate, identically on native and wasm,
  and the difference wraps in `i32` (`[INT_MIN, 0]`
  gives `INT_MIN` back, `[INT_MIN, INT_MAX]` gives
  `1`); empty and null arrays panic, like `range`),
  `productabs(arr)` (returns `int`; product of the
  absolute values of an `int[]`, and of a `bool[]`
  counting `true` as `1` and `false` as `0`, so any
  `false` or `0` zeroes it, like `product` over the
  absolute values, so `[-2, 3]` gives `6`; the original
  array is not reordered; each element is widened to
  `i64` before `abs`, so `abs(INT_MIN)` is `2147483648`
  in the `i64` intermediate, identically on native and
  wasm, multiplication wraps like `product` and the
  result wraps in `i32` (a lone `INT_MIN` gives
  `INT_MIN` back); empty is `1`, a null array panics,
  like `product`),
  `uniqueabs(arr)` (returns `int`; number of distinct
  absolute values of an `int[]`, and of a `bool[]`
  counting `true` as `1` and `false` as `0`, so at most
  `2`, like `unique` over the absolute values, so `-3`
  and `3` count once; the original array is not
  reordered; each element is widened to `i64` before
  `abs`, so `abs(INT_MIN)` is `2147483648` in the `i64`
  intermediate, identically on native and wasm, and
  `INT_MIN` and `INT_MAX` stay distinct; empty is `0`,
  a null array panics, like `unique`),
  `countabs(arr, value)` (returns `int`; number of
  elements of an `int[]` whose absolute value equals
  `abs(value)`, and of a `bool[]` counting `true` as
  `1` and `false` as `0`, so `countabs(boolarr, -1)`
  counts the trues, like `count` over the absolute
  values, so `-3` and `3` both match value `3` and
  value `-3`; the original array is not reordered;
  each element and the value are widened to `i64`
  before `abs`, so `abs(INT_MIN)` is `2147483648` in
  the `i64` intermediate, identically on native and
  wasm, so `countabs([INT_MIN], INT_MIN)` is `1` and
  `countabs([INT_MIN], INT_MAX)` is `0`; empty is `0`,
  a null array panics, like `count`),
  `countgt(arr, threshold)` (returns `int`; number of int/bool
  elements strictly greater than the signed threshold; bool true
  is `1` and false is `0`; empty is `0`, null panics),
  `countlt(arr, threshold)` (returns `int`; number of int/bool
  elements strictly less than the signed threshold; bool true
  is `1` and false is `0`; empty is `0`, null panics),
  `counteq(arr, threshold)` (returns `int`; number of int/bool
  elements equal to the signed threshold; bool true is `1` and
  false is `0`; empty is `0`, null panics),
  `containsabs(arr, value)` (returns `bool`; true if
  some element of an `int[]` has absolute value equal
  to `abs(value)`, and of a `bool[]` counting `true`
  as `1` and `false` as `0`, so
  `containsabs(boolarr, -1)` is true when some element
  is true, like `contains` over the absolute values,
  so `-3` and `3` both match value `3` and value `-3`;
  the original array is not reordered; each element
  and the value are widened to `i64` before `abs`, so
  `abs(INT_MIN)` is `2147483648` in the `i64`
  intermediate, identically on native and wasm, so
  `containsabs([INT_MIN], INT_MIN)` is true and
  `containsabs([INT_MIN], INT_MAX)` is false; empty
  is false, a null array panics, like `contains`),
  `indexofabs(arr, value)` (returns `int`; first index
  whose element of an `int[]` has absolute value equal
  to `abs(value)`, or `-1`, and of a `bool[]` counting
  `true` as `1` and `false` as `0`, so
  `indexofabs(boolarr, -1)` finds the first true, like
  `index_of` over the absolute values, so `-3` and `3`
  both match value `3` and value `-3`; the original
  array is not reordered; each element and the value
  are widened to `i64` before `abs`, so
  `abs(INT_MIN)` is `2147483648` in the `i64`
  intermediate, identically on native and wasm, so
  `indexofabs([INT_MIN], INT_MIN)` is `0` and
  `indexofabs([INT_MIN], INT_MAX)` is `-1`; empty is
  `-1`, a null array panics, like `index_of`),
  `lastindexofabs(arr, value)` (returns `int`; last
  index whose element of an `int[]` has absolute value
  equal to `abs(value)`, or `-1`, and of a `bool[]`
  counting `true` as `1` and `false` as `0`, so
  `lastindexofabs(boolarr, -1)` finds the last true,
  like `indexofabs` scanning the whole array, so `-3`
  and `3` both match value `3` and value `-3`; the
  original array is not reordered; each element and
  the value are widened to `i64` before `abs`, so
  `abs(INT_MIN)` is `2147483648` in the `i64`
  intermediate, identically on native and wasm, so
  `lastindexofabs([INT_MIN, 0, INT_MIN], INT_MIN)` is
  `2` and `lastindexofabs([INT_MIN], INT_MAX)` is
  `-1`; empty is `-1`, a null array panics, like
  `indexofabs`),
  `varianceabs(arr)` (returns `int`; population
  variance of the absolute values of an `int[]`, and of
  a `bool[]` counting `true` as `1` and `false` as
  `0`, by the exact formula
  `(n*sum(ax*ax) - sum(ax)^2) / (n*n)` with division
  truncating toward zero, so `-3` and `3` count
  together and `varianceabs([-3, 3])` is `0` while a
  mixed `bool[]` is `0`; the original array is not
  reordered; each element is widened to `i64` before
  `abs`, so `abs(INT_MIN)` is `2147483648` in the
  `i64` intermediate, `i64` intermediates wrap
  identically on native and wasm and the result wraps
  in `i32`, so `varianceabs([INT_MIN, 0])` is `0` and
  `varianceabs([INT_MAX, 0])` is `-1073741824`; empty
  and null arrays panic, like `variance`),
  `stddevabs(arr)` (returns `int`; population standard
  deviation of the absolute values of an `int[]`, and of
  a `bool[]` counting `true` as `1` and `false` as
  `0`, as the integer floor square root of
  `varianceabs(arr)` exactly like `stddev` over
  `variance`: the exact `i64` variance of absolute
  values wraps in `i32` first and a wrapped variance
  of `0` or negative gives `0`, so `-3` and `3` count
  together and `stddevabs([-3, 3])` is `0`,
  `stddevabs([0, 4])` is `2` and `stddevabs([0, 2])`
  is `1` while a mixed `bool[]` is `0`; the original
  array is not reordered; each element is widened to
  `i64` before `abs`, so `abs(INT_MIN)` is `2147483648`
  in the `i64` intermediate, `i64` intermediates wrap
  identically on native and wasm, so
  `stddevabs([INT_MIN, 0])` is `0` and
  `stddevabs([INT_MAX, 0])` is `0` because
  `varianceabs` there wraps to `-1073741824`; empty
  and null arrays panic, like `stddev`),
  `rmsabs(arr)` (returns `int`; root mean square of the
  absolute values of an `int[]`, and of a `bool[]`
  counting `true` as `1` and `false` as `0`, as the
  integer floor square root of `sum(abs(x)^2)/n` with
  division truncating toward zero exactly like `rms`,
  so `rmsabs([-3, 4])` is `3`, `rmsabs([3, 4])` is
  `3`, `rmsabs([-5])` is `5` and `rmsabs([0, 0])` is
  `0` while a mixed `bool[]` is `0` and
  `rmsabs([true, true])` is `1`, and it is `0` when
  the mean of squares is `0` or wraps negative on a
  big array; the original array is not reordered; each
  element is widened to `i64` before `abs`, so
  `abs(INT_MIN)` is `2147483648` in the `i64`
  intermediate, `i64` intermediates wrap identically
  on native and wasm like `rms` and the result wraps
  in `i32`, so `rmsabs([INT_MIN])` is `INT_MIN`,
  `rmsabs([INT_MAX, 0])` is `1518500249` and
  `rmsabs([INT_MIN, 0])` is `1518500249`; empty and
  null arrays panic, like `rms`),
  `sumsqabs(arr)` (returns `int`; sum of squares of the
  absolute values of an `int[]`, and of a `bool[]`
  counting `true` as `1` and `false` as `0`, as
  `sum(abs(x)^2)` exactly like `sumsq`, so
  `sumsqabs([-3, 4])` is `25`, `sumsqabs([3, 4])` is
  `25`, `sumsqabs([-5])` is `25` and `sumsqabs([0, 0])`
  is `0` while a mixed `bool[]` is `2` and
  `sumsqabs([true, true, true])` is `3`; the original
  array is not reordered; each element is widened to
  `i64` before `abs`, so `abs(INT_MIN)` is `2147483648`
  in the `i64` intermediate, `i64` intermediates wrap
  identically on native and wasm like `sumsq` and the
  result wraps in `i32`, so `sumsqabs([INT_MIN])` is
  `0`, `sumsqabs([INT_MAX, 0])` is `1` and
  `sumsqabs([INT_MIN, 0])` is `0`; empty is `0`, a null
  array panics, like `sumsq`),
  `midrangeabs(arr)` (returns `int`; midrange of the
  absolute values of an `int[]`, and of a `bool[]`
  counting `true` as `1` and `false` as `0`, as
  `(min(abs(x)) + max(abs(x))) / 2` truncating toward
  zero, so `midrangeabs([-3, 4])` is `3`,
  `midrangeabs([3, 4])` is `3`, `midrangeabs([-5])` is
  `5` and `midrangeabs([0, 0])` is `0` while a mixed
  `bool[]` is `0` and `midrangeabs([true, true])` is
  `1`; the original array is not reordered; each
  element is widened to `i64` before `abs`, so
  `abs(INT_MIN)` is `2147483648` in the `i64`
  intermediate and the result wraps in `i32`, so
  `midrangeabs([INT_MIN])` is `INT_MIN`,
  `midrangeabs([INT_MAX, 0])` is `1073741823` and
  `midrangeabs([INT_MIN, 0])` is `1073741824`; empty
  and null arrays panic, like `rangeabs`),
  `meandevabs(arr)` (returns `int`; mean absolute
  deviation of the absolute values of an `int[]`, and
  of a `bool[]` counting `true` as `1` and `false` as
  `0`: first `meanabs` is kept in `i64` as
  `trunc(sum(abs(x))/n)` like `meanabs` without the
  `i32` wrap, then the result is
  `trunc(sum(|abs(x)-meanabs|)/n)`, so
  `meandevabs([0, 4])` is `2`,
  `meandevabs([0, -4, 4, 8])` is `2`,
  `meandevabs([-3, 4])` is `0`, `meandevabs([3, 4])`
  is `0`, `meandevabs([-5])` is `0` and
  `meandevabs([0, 0])` is `0` while a mixed `bool[]`
  is `0` and `meandevabs([true, true])` is `0`; the
  original array is not reordered; each element is
  widened to `i64` before `abs`, so `abs(INT_MIN)` is
  `2147483648` in the `i64` intermediate, both `i64`
  sums wrap with signed truncating division like
  `meanabs` and the result wraps in `i32`, so
  `meandevabs([INT_MIN])` is `0`,
  `meandevabs([INT_MAX, 0])` is `1073741823` and
  `meandevabs([INT_MIN, 0])` is `1073741824`; empty
  and null arrays panic, like `meanabs`),
  `madabs(arr)` (returns `int`; median absolute
  deviation of the absolute values of an `int[]`, and
  of a `bool[]` counting `true` as `1` and `false` as
  `0`: `median(|abs(x)-center|)` where `center` is
  `medianabs` kept in `i64` without the `i32` wrap,
  like `meanabs` in `meandevabs` (odd middle abs,
  even truncating mean of the two middle abs values),
  then the median of the deviations the same way in
  `i64`, so `madabs([0, 4])` is `2`,
  `madabs([0, -4, 4, 8])` is `2`,
  `madabs([0, 0, -10])` is `0`, `madabs([0, -3])` is
  `1`, `madabs([-3, 4])` is `0`, `madabs([3, 4])` is
  `0`, `madabs([-5])` is `0` and `madabs([0, 0])` is
  `0` while a mixed `bool[]` is `0` and
  `madabs([true, true])` is `0`; the original array
  is not reordered; each element is widened to `i64`
  before `abs`, so `abs(INT_MIN)` is `2147483648` in
  the `i64` intermediate and the result wraps in
  `i32`, so `madabs([INT_MIN])` is `0`,
  `madabs([INT_MIN, INT_MIN])` is `0`,
  `madabs([INT_MAX, 0])` is `1073741823` and
  `madabs([INT_MIN, 0])` is `1073741824`; empty and
  null arrays panic, like `medianabs`),
  `char_at`, `substr`, `chr`, `int_to_str`, `str_to_int`,
  `read_file`, `write_file`, `read_line`, `read_bytes`,
  `stdin_eof`, `write_stdout`, `arg_count`, `arg`, `exit`,
  `exec` (run a shell command, returns exit code), `getenv`,
  `write_stderr` (native only, no trailing newline).
- `//` comments. One file per program (for now).
- PL: `insert(arr, i, wartosc)` wstawia element pod indeksem
  `i` (0..len, `i == len` dopisuje na koncu), przesuwajac
  reszte w prawo; indeks poza zakresem albo pusta (null)
  tablica konczy program panika, tak samo na x86-64 i wasm.
  `reverse(arr)` odwraca tablice w miejscu (kazdy typ
  elementu); pusta i jednoelementowa bez zmian, null panika.
  `contains(arr, wartosc)` zwraca bool: czy element jest w
  tablicy; stringi porownywane po tresci, zagniezdzone
  tablice po tozsamosci; pusta daje false, null panika.
  `index_of(arr, wartosc)` zwraca int: pierwszy indeks albo
  -1, ta sama rownosc co contains; pusta daje -1, null panika.
  `count(arr, wartosc)` zwraca int: liczba trafien, ta sama
  rownosc co contains; pusta daje 0, null panika.
  `sum(arr)` zwraca int: suma int[] (bool[] true=1);
  pusta daje 0, null panika.
  `avg(arr)` zwraca int: srednia int[]/bool[] jak sum,
  dzielenie calkowite w strone zera; pusta i null panika.
  `median(arr)` zwraca int: wartosc srodkowa int[]/bool[]
  jak sum, parzysta dlugosc to srednia dwoch srodkowych
  (dzielenie w strone zera), oryginal bez zmian kolejnosci;
  pusta i null panika.
  `product(arr)` zwraca int: iloczyn int[] (bool[] true=1,
  false=0, wiec false albo 0 zeruje wynik); pusta daje 1,
  null panika, przepelnienie zawija sie (wrap).
  `min(arr)` zwraca int: najmniejszy element int[]
  (bool[] true=1, false=0, wiec 0 jesli jest false, inaczej
  1); pusta i null panika.
  `max(arr)` zwraca int: najwiekszy element int[]
  (bool[] true=1, false=0, wiec 1 jesli jest true, inaczej
  0); pusta i null panika.
  `range(arr)` zwraca int: najwiekszy minus najmniejszy
  element int[] (bool[] true=1, false=0, wiec 1 dla
  mieszanej, inaczej 0); pusta i null panika, overflow
  zawija sie.
  `mode(arr)` zwraca int: najczestszy element int[]
  (bool[] true=1, false=0); remis daje najmniejsza
  wartosc sposrod najczestszych, oryginal bez zmian
  kolejnosci; pusta i null panika.
  `unique(arr)` zwraca int: liczba roznych elementow
  int[] (bool[] true=1, false=0, wiec co najwyzej 2);
  oryginal bez zmian kolejnosci; pusta daje 0, null
  panika.
  `variance(arr)` zwraca int: wariancja populacyjna int[]
  (bool[] true=1, false=0), dokladny wzor
  (n*sum(x*x)-sum(x)^2)/(n*n), dzielenie calkowite w
  strone zera, wiec mieszana bool[] daje 0; oryginal bez
  zmian kolejnosci; posrednie i64 zawijaja sie tak samo
  native i wasm, wynik zawija sie w i32; pusta i null
  panika.
  `stddev(arr)` zwraca int: odchylenie standardowe
  populacyjne int[] (bool[] true=1, false=0), calkowity
  pierwiastek w dol z variance(arr), wiec 0 gdy wariancja
  jest 0 albo zawija sie ujemnie na duzej tablicy;
  oryginal bez zmian kolejnosci; pusta i null panika.
  `rms(arr)` zwraca int: pierwiastek ze sredniej
  kwadratow int[] (bool[] true=1, false=0), calkowity
  pierwiastek w dol z sum(x*x)/n, dzielenie calkowite w
  strone zera, wiec 0 gdy srednia kwadratow jest 0 albo
  zawija sie ujemnie na duzej tablicy; oryginal bez
  zmian kolejnosci; posrednie i64 zawijaja sie tak samo
  native i wasm; pusta i null panika.
  `sumsq(arr)` zwraca int: suma kwadratow int[]
  (bool[] true=1, false=0), sum(x*x); oryginal bez
  zmian kolejnosci; posrednie i64 zawijaja sie tak samo
  native i wasm, wynik zawija sie w i32; pusta daje 0,
  null panika.
  `sumabs(arr)` zwraca int: suma wartosci bezwzglednych
  int[] (bool[] true=1, false=0), sum(abs(x)); oryginal
  bez zmian kolejnosci; element poszerzany do i64 przed
  abs, wiec abs(INT_MIN)=2147483648 w posrednim i64,
  posrednie i64 zawijaja sie tak samo native i wasm,
  wynik zawija sie w i32 (sam INT_MIN daje INT_MIN);
  pusta daje 0, null panika.
  `meanabs(arr)` zwraca int: srednia wartosci
  bezwzglednych int[] (bool[] true=1, false=0),
  sum(abs(x))/len, dzielenie calkowite w strone zera;
  oryginal bez zmian kolejnosci; element poszerzany do
  i64 przed abs, wiec abs(INT_MIN)=2147483648 w
  posrednim i64, posrednie i64 zawijaja sie tak samo
  native i wasm (suma zawinieta ujemnie jako i64 ze
  znakiem nadal dzieli sie w strone zera, to samo
  dzielenie ze znakiem na obu backendach), wynik
  zawija sie w i32 (sam INT_MIN daje INT_MIN); pusta
  i null panika, jak avg.
  `maxabs(arr)` zwraca int: najwieksza wartosc
  bezwzgledna int[] (bool[] true=1, false=0),
  max(abs(x)); oryginal bez zmian kolejnosci; element
  poszerzany do i64 przed abs, wiec
  abs(INT_MIN)=2147483648 w posrednim i64, tak samo
  native i wasm, wynik zawija sie w i32 (sam INT_MIN
  daje INT_MIN); pusta i null panika, jak avg.
  `minabs(arr)` zwraca int: najmniejsza wartosc
  bezwzgledna int[] (bool[] true=1, false=0),
  min(abs(x)); oryginal bez zmian kolejnosci; element
  poszerzany do i64 przed abs, wiec
  abs(INT_MIN)=2147483648 w posrednim i64, tak samo
  native i wasm, wynik zawija sie w i32 (sam INT_MIN
  daje INT_MIN); pusta i null panika, jak avg.
  `argmin(arr)` zwraca int: pierwszy indeks
  najmniejszego elementu int[] (bool[] true=1,
  false=0); remis trzyma pierwszy indeks; oryginal
  bez zmian kolejnosci; pusta i null panika, jak min.
  `argmax(arr)` zwraca int: pierwszy indeks
  najwiekszego elementu int[] (bool[] true=1,
  false=0); remis trzyma pierwszy indeks; oryginal
  bez zmian kolejnosci; pusta i null panika, jak max.
  `argmaxabs(arr)` zwraca int: pierwszy indeks
  elementu o najwiekszej wartosci bezwzglednej int[]
  (bool[] true=1, false=0); remis trzyma pierwszy
  indeks; oryginal bez zmian kolejnosci; element
  poszerzany do i64 przed abs, wiec
  abs(INT_MIN)=2147483648 w posrednim i64, tak samo
  native i wasm, INT_MIN wygrywa z INT_MAX; pusta i
  null panika, jak maxabs.
  `argminabs(arr)` zwraca int: pierwszy indeks
  elementu o najmniejszej wartosci bezwzglednej int[]
  (bool[] true=1, false=0); remis trzyma pierwszy
  indeks; oryginal bez zmian kolejnosci; element
  poszerzany do i64 przed abs, wiec
  abs(INT_MIN)=2147483648 w posrednim i64, tak samo
  native i wasm, INT_MIN przegrywa z 0, a INT_MAX
  wygrywa z INT_MIN; pusta i null panika, jak minabs.
  `medianabs(arr)` zwraca int: mediana wartosci
  bezwzglednych int[] (bool[] true=1, false=0);
  nieparzysta dlugosc to srodkowa wartosc bezwzgledna,
  parzysta to srednia dwoch srodkowych wartosci
  bezwzglednych (dzielenie w strone zera); oryginal
  bez zmian kolejnosci; element poszerzany do i64
  przed abs, wiec abs(INT_MIN)=2147483648 w posrednim
  i64, tak samo native i wasm, srednia parzysta liczona
  w i64, wynik zawija sie w i32 (sam INT_MIN i
  [INT_MIN, INT_MIN] daja INT_MIN, [INT_MIN, 0] daje
  1073741824); pusta i null panika, jak median.
  `modeabs(arr)` zwraca int: najczestsza wartosc
  bezwzgledna int[] (bool[] true=1, false=0), wiec -3
  i 3 licza sie razem, a wynik to sama wartosc
  bezwzgledna; remis wygrywa najmniejsza wartosc
  bezwzgledna sposrod najczestszych, jak mode;
  oryginal bez zmian kolejnosci; element poszerzany
  do i64 przed abs, wiec abs(INT_MIN)=2147483648 w
  posrednim i64, tak samo native i wasm, wynik zawija
  sie w i32 (sam INT_MIN daje INT_MIN, a
  [INT_MIN, INT_MAX] daje INT_MAX, bo 2147483647 jest
  mniejsza wartoscia bezwzgledna); pusta i null
  panika, jak mode.
  `rangeabs(arr)` zwraca int: najwieksza wartosc
  bezwzgledna minus najmniejsza wartosc bezwzgledna
  int[] (bool[] true=1, false=0), jak range na
  wartosciach bezwzglednych, wiec jeden element daje
  0; oryginal bez zmian kolejnosci; element
  poszerzany do i64 przed abs, wiec
  abs(INT_MIN)=2147483648 w posrednim i64, tak samo
  native i wasm, roznica zawija sie w i32
  ([INT_MIN, 0] daje INT_MIN, [INT_MIN, INT_MAX] daje
  1); pusta i null panika, jak range.
  `productabs(arr)` zwraca int: iloczyn wartosci
  bezwzglednych int[] (bool[] true=1, false=0, wiec
  false albo 0 zeruje wynik), jak product na
  wartosciach bezwzglednych, wiec [-2, 3] daje 6;
  oryginal bez zmian kolejnosci; element poszerzany
  do i64 przed abs, wiec abs(INT_MIN)=2147483648 w
  posrednim i64, tak samo native i wasm, mnozenie
  zawija sie jak product, a wynik zawija sie w i32
  (sam INT_MIN daje INT_MIN); pusta daje 1, null
  panika, jak product.
  `uniqueabs(arr)` zwraca int: liczba roznych wartosci
  bezwzglednych int[] (bool[] true=1, false=0, wiec co
  najwyzej 2), jak unique na wartosciach bezwzglednych,
  wiec -3 i 3 licza sie raz; oryginal bez zmian
  kolejnosci; element poszerzany do i64 przed abs,
  wiec abs(INT_MIN)=2147483648 w posrednim i64, tak
  samo native i wasm, a INT_MIN i INT_MAX sa rozne;
  pusta daje 0, null panika, jak unique.
  `countabs(arr, wartosc)` zwraca int: liczba elementow
  int[] o wartosci bezwzglednej rownej abs(wartosc)
  (bool[] true=1, false=0, wiec countabs(boolarr, -1)
  liczy true), jak count na wartosciach bezwzglednych,
  wiec -3 i 3 pasuja do wartosci 3 i do wartosci -3;
  oryginal bez zmian kolejnosci; element i wartosc
  poszerzane do i64 przed abs, wiec
  abs(INT_MIN)=2147483648 w posrednim i64, tak samo
  native i wasm, wiec countabs([INT_MIN], INT_MIN)=1
  a countabs([INT_MIN], INT_MAX)=0; pusta daje 0,
  null panika, jak count.
  `countgt(arr, prog)` zwraca int: liczba elementow int/bool
  wiekszych od signed progu; true=1, false=0; pusta daje 0,
  null panikuje.
  `countlt(arr, prog)` zwraca int: liczba elementow int/bool
  mniejszych od signed progu; true=1, false=0; pusta daje 0,
  null panikuje.
  `counteq(arr, prog)` zwraca int: liczba elementow int/bool
  rownych signed progowi; true=1, false=0; pusta daje 0,
  null panikuje.
  `containsabs(arr, wartosc)` zwraca bool: true gdy
  jakis element int[] ma wartosc bezwzgledna rowna
  abs(wartosc) (bool[] true=1, false=0, wiec
  containsabs(boolarr, -1) jest true gdy jakis
  element jest true), jak contains na wartosciach
  bezwzglednych, wiec -3 i 3 pasuja do wartosci 3 i
  do wartosci -3; oryginal bez zmian kolejnosci;
  element i wartosc poszerzane do i64 przed abs,
  wiec abs(INT_MIN)=2147483648 w posrednim i64, tak
  samo native i wasm, wiec
  containsabs([INT_MIN], INT_MIN) jest true a
  containsabs([INT_MIN], INT_MAX) jest false; pusta
  daje false, null panika, jak contains.
  `indexofabs(arr, wartosc)` zwraca int: pierwszy
  indeks elementu int[] o wartosci bezwzglednej rownej
  abs(wartosc) albo -1 (bool[] true=1, false=0, wiec
  indexofabs(boolarr, -1) znajduje pierwszy true), jak
  index_of na wartosciach bezwzglednych, wiec -3 i 3
  pasuja do wartosci 3 i do wartosci -3; oryginal bez
  zmian kolejnosci; element i wartosc poszerzane do
  i64 przed abs, wiec abs(INT_MIN)=2147483648 w
  posrednim i64, tak samo native i wasm, wiec
  indexofabs([INT_MIN], INT_MIN)=0 a
  indexofabs([INT_MIN], INT_MAX)=-1; pusta daje -1,
  null panika, jak index_of.
  `lastindexofabs(arr, wartosc)` zwraca int: ostatni
  indeks elementu int[] o wartosci bezwzglednej rownej
  abs(wartosc) albo -1 (bool[] true=1, false=0, wiec
  lastindexofabs(boolarr, -1) znajduje ostatni true),
  jak indexofabs na calej tablicy, wiec -3 i 3 pasuja
  do wartosci 3 i do wartosci -3; oryginal bez zmian
  kolejnosci; element i wartosc poszerzane do i64
  przed abs, wiec abs(INT_MIN)=2147483648 w posrednim
  i64, tak samo native i wasm, wiec
  lastindexofabs([INT_MIN,0,INT_MIN], INT_MIN)=2 a
  lastindexofabs([INT_MIN], INT_MAX)=-1; pusta daje
  -1, null panika, jak indexofabs.
  `varianceabs(arr)` zwraca int: wariancja populacyjna
  wartosci bezwzglednych int[] (bool[] true=1,
  false=0), dokladny wzor
  (n*sum(ax*ax)-sum(ax)^2)/(n*n), dzielenie w strone
  zera, wiec -3 i 3 licza sie razem i
  varianceabs([-3,3])=0, mieszany bool[] daje 0;
  oryginal bez zmian kolejnosci; element poszerzany
  do i64 przed abs, wiec abs(INT_MIN)=2147483648
  w posrednim i64, posrednie i64 zawijaja tak samo
  native i wasm, wynik zawija w i32, wiec
  varianceabs([INT_MIN,0])=0 a
  varianceabs([INT_MAX,0])=-1073741824; pusta i null
  panika, jak variance.
  `stddevabs(arr)` zwraca int: odchylenie standardowe
  populacyjne wartosci bezwzglednych int[] (bool[]
  true=1, false=0), calkowity pierwiastek w dol
  z varianceabs(arr) dokladnie jak stddev
  z variance: dokladna wariancja i64 wartosci
  bezwzglednych najpierw zawija sie w i32,
  a zawinieta wariancja 0 albo ujemna daje 0, wiec
  -3 i 3 licza sie razem i stddevabs([-3,3])=0,
  stddevabs([0,4])=2 a stddevabs([0,2])=1,
  mieszany bool[] daje 0; oryginal bez zmian
  kolejnosci; element poszerzany do i64 przed abs,
  wiec abs(INT_MIN)=2147483648 w posrednim i64,
  posrednie i64 zawijaja tak samo native i wasm,
  wiec stddevabs([INT_MIN,0])=0 a
  stddevabs([INT_MAX,0])=0, bo varianceabs zawija
  tam do -1073741824; pusta i null panika, jak
  stddev.
  `rmsabs(arr)` zwraca int: pierwiastek ze sredniej
  kwadratow wartosci bezwzglednych int[] (bool[]
  true=1, false=0), calkowity pierwiastek w dol
  z sum(abs(x)^2)/n z dzieleniem obcinajacym do zera
  dokladnie jak rms, wiec rmsabs([-3,4])=3,
  rmsabs([3,4])=3, rmsabs([-5])=5 a rmsabs([0,0])=0,
  mieszany bool[] daje 0 a rmsabs([true,true])=1,
  i 0 gdy srednia kwadratow jest 0 albo zawija sie
  ujemnie na duzej tablicy; oryginal bez zmian
  kolejnosci; element poszerzany do i64 przed abs,
  wiec abs(INT_MIN)=2147483648 w posrednim i64,
  posrednie i64 zawijaja tak samo native i wasm jak
  rms a wynik zawija w i32, wiec
  rmsabs([INT_MIN])=INT_MIN,
  rmsabs([INT_MAX,0])=1518500249 a
  rmsabs([INT_MIN,0])=1518500249; pusta i null
  panika, jak rms.
  `sumsqabs(arr)` zwraca int: suma kwadratow wartosci
  bezwzglednych int[] (bool[] true=1, false=0),
  sum(abs(x)^2) dokladnie jak sumsq, wiec
  sumsqabs([-3,4])=25, sumsqabs([3,4])=25,
  sumsqabs([-5])=25 a sumsqabs([0,0])=0, mieszany
  bool[] daje 2 a sumsqabs([true,true,true])=3;
  oryginal bez zmian kolejnosci; element poszerzany
  do i64 przed abs, wiec abs(INT_MIN)=2147483648
  w posrednim i64, posrednie i64 zawijaja tak samo
  native i wasm jak sumsq a wynik zawija w i32, wiec
  sumsqabs([INT_MIN])=0, sumsqabs([INT_MAX,0])=1 a
  sumsqabs([INT_MIN,0])=0; pusta daje 0, null panika,
  jak sumsq.
  `midrangeabs(arr)` zwraca int: srodek zakresu
  wartosci bezwzglednych int[] (bool[] true=1,
  false=0), (min(abs(x))+max(abs(x)))/2 z obcieciem
  do zera, wiec midrangeabs([-3,4])=3,
  midrangeabs([3,4])=3, midrangeabs([-5])=5 a
  midrangeabs([0,0])=0, mieszany bool[] daje 0 a
  midrangeabs([true,true])=1; oryginal bez zmian
  kolejnosci; element poszerzany do i64 przed abs,
  wiec abs(INT_MIN)=2147483648 w posrednim i64 a
  wynik zawija w i32, wiec midrangeabs([INT_MIN])
  =INT_MIN, midrangeabs([INT_MAX,0])=1073741823 a
  midrangeabs([INT_MIN,0])=1073741824; pusta i null
  panika, jak rangeabs.
  `meandevabs(arr)` zwraca int: srednie odchylenie
  bezwzgledne wartosci bezwzglednych int[] (bool[]
  true=1, false=0): najpierw meanabs trzymane w i64
  jako trunc(sum(abs(x))/n) jak meanabs bez zawijania
  i32, potem wynik trunc(sum(|abs(x)-meanabs|)/n),
  wiec meandevabs([0,4])=2,
  meandevabs([0,-4,4,8])=2, meandevabs([-3,4])=0,
  meandevabs([3,4])=0, meandevabs([-5])=0 a
  meandevabs([0,0])=0, mieszany bool[] daje 0 a
  meandevabs([true,true])=0; oryginal bez zmian
  kolejnosci; element poszerzany do i64 przed abs,
  wiec abs(INT_MIN)=2147483648 w posrednim i64, obie
  sumy i64 zawijaja z dzieleniem ze znakiem i
  obcieciem do zera jak meanabs a wynik zawija w i32,
  wiec meandevabs([INT_MIN])=0,
  meandevabs([INT_MAX,0])=1073741823 a
  meandevabs([INT_MIN,0])=1073741824; pusta i null
  panika, jak meanabs.
  `madabs(arr)` zwraca int: medianowe odchylenie
  bezwzgledne wartosci bezwzglednych int[] (bool[]
  true=1, false=0): median(|abs(x)-center|), gdzie
  center to medianabs trzymane w i64 bez zawijania
  i32, jak meanabs w meandevabs (nieparzyste srodkowe
  abs, parzyste srednia z obcieciem dwoch srodkowych
  abs), potem mediana odchylen tak samo w i64, wiec
  madabs([0,4])=2, madabs([0,-4,4,8])=2,
  madabs([0,0,-10])=0, madabs([0,-3])=1,
  madabs([-3,4])=0, madabs([3,4])=0, madabs([-5])=0
  a madabs([0,0])=0, mieszany bool[] daje 0 a
  madabs([true,true])=0; oryginal bez zmian
  kolejnosci; element poszerzany do i64 przed abs,
  wiec abs(INT_MIN)=2147483648 w posrednim i64 a
  wynik zawija w i32, wiec madabs([INT_MIN])=0,
  madabs([INT_MIN,INT_MIN])=0,
  madabs([INT_MAX,0])=1073741823 a
  madabs([INT_MIN,0])=1073741824; pusta i null
  panika, jak medianabs.
- SZ: `insert(arr,i,v)` i=0..len;len=append;shift R;
  i>len|null=panic/trap;native=wasm.
  `reverse(arr)` in-place;empty/single=noop;null=panic/trap.
  `contains(arr,v)->bool`;str=content;nested=identity;empty=false;null=panic/trap.
  `index_of(arr,v)->int` first|-1;eq=contains;empty=-1;null=panic/trap.
  `count(arr,v)->int` matches;eq=contains;empty=0;null=panic/trap.
  `sum(arr)->int` int[] total;bool true=1;empty=0;null=panic/trap.
  `avg(arr)->int` mean;trunc div;empty|null=panic/trap.
  `median(arr)->int` middle;even=trunc mean of 2 middles;orig order kept;empty|null=panic/trap.
  `product(arr)->int` int[] product;bool true=1 false=0 zeroes;empty=1;null=panic/trap;overflow wraps.
  `min(arr)->int` smallest;bool true=1 false=0;empty|null=panic/trap.
  `max(arr)->int` largest;bool true=1 false=0;empty|null=panic/trap.
  `range(arr)->int` max-min;bool true=1 false=0;empty|null=panic/trap;overflow wraps.
  `mode(arr)->int` most frequent;tie=smallest;bool true=1 false=0;orig order kept;empty|null=panic/trap.
  `unique(arr)->int` distinct count;bool true=1 false=0 max2;orig order kept;empty=0;null=panic/trap.
  `variance(arr)->int` population;(n*sum(x*x)-sum(x)^2)/(n*n) trunc0;bool true=1 false=0 mixed=0;orig order kept;i64 wraps;result i32 wraps;empty|null=panic/trap.
  `stddev(arr)->int` population;floor sqrt(variance);var<=0=0;bool true=1 false=0;orig order kept;empty|null=panic/trap.
  `rms(arr)->int` floor sqrt(sum(x*x)/n trunc0);mean<=0=0;bool true=1 false=0;orig order kept;i64 wraps;empty|null=panic/trap.
  `sumsq(arr)->int` sum(x*x);bool true=1 false=0;orig order kept;i64 wraps;result i32 wraps;empty=0;null=panic/trap.
  `sumabs(arr)->int` sum(abs(x));bool true=1 false=0;orig order kept;i64 abs INT_MIN=2147483648;i64 wraps;result i32 wraps;empty=0;null=panic/trap.
  `meanabs(arr)->int` sum(abs(x))/len trunc0;bool true=1 false=0;orig order kept;i64 abs INT_MIN=2147483648;i64 wraps;wrapped-neg total signed div trunc0 native=wasm;result i32 wraps;empty|null=panic/trap.
  `maxabs(arr)->int` max(abs(x));bool true=1 false=0;orig order kept;i64 abs INT_MIN=2147483648;result i32 wraps;empty|null=panic/trap.
  `minabs(arr)->int` min(abs(x));bool true=1 false=0;orig order kept;i64 abs INT_MIN=2147483648;result i32 wraps;empty|null=panic/trap.
  `argmin(arr)->int` first index of smallest;tie=first;bool true=1 false=0;orig order kept;empty|null=panic/trap.
  `argmax(arr)->int` first index of largest;tie=first;bool true=1 false=0;orig order kept;empty|null=panic/trap.
  `argmaxabs(arr)->int` first index of largest abs(x);tie=first;bool true=1 false=0;orig order kept;i64 abs INT_MIN=2147483648 wins over INT_MAX;empty|null=panic/trap.
  `argminabs(arr)->int` first index of smallest abs(x);tie=first;bool true=1 false=0;orig order kept;i64 abs INT_MIN=2147483648 loses to 0, INT_MAX wins over INT_MIN;empty|null=panic/trap.
  `medianabs(arr)->int` median of abs(x);odd=middle abs;even=trunc mean of 2 middle abs in i64;bool true=1 false=0;orig order kept;i64 abs INT_MIN=2147483648;result i32 wraps ([INT_MIN]=INT_MIN, [INT_MIN,INT_MIN]=INT_MIN, [INT_MIN,0]=1073741824);empty|null=panic/trap.
  `modeabs(arr)->int` most frequent abs(x);-3+3 count together;result=abs value;tie=smallest abs;bool true=1 false=0;orig order kept;i64 abs INT_MIN=2147483648;result i32 wraps ([INT_MIN]=INT_MIN, [INT_MIN,INT_MAX]=INT_MAX);empty|null=panic/trap.
  `rangeabs(arr)->int` max(abs(x))-min(abs(x));single=0;bool true=1 false=0;orig order kept;i64 abs INT_MIN=2147483648;result i32 wraps ([INT_MIN,0]=INT_MIN, [INT_MIN,INT_MAX]=1);empty|null=panic/trap.
  `productabs(arr)->int` product(abs(x));bool true=1 false=0 zeroes;orig order kept;i64 abs INT_MIN=2147483648;mul wraps;result i32 wraps ([INT_MIN]=INT_MIN, [-2,3]=6, [0,-5]=0);empty=1;null=panic/trap.
  `uniqueabs(arr)->int` distinct abs(x) count;-3+3 once;bool true=1 false=0;orig order kept;i64 abs INT_MIN=2147483648 distinct from INT_MAX;empty=0;null=panic/trap.
  `countabs(arr,v)->int` count abs(x)==abs(v);-3+3 match 3 and -3;bool true=1 false=0, v=-1 counts true;orig order kept;i64 abs INT_MIN=2147483648 distinct from INT_MAX ([INT_MIN],INT_MIN=1; [INT_MIN],INT_MAX=0);empty=0;null=panic/trap.
  `containsabs(arr,v)->bool` some abs(x)==abs(v);-3+3 match 3 and -3;bool true=1 false=0, v=-1 matches true;orig order kept;i64 abs INT_MIN=2147483648 distinct from INT_MAX ([INT_MIN],INT_MIN=true; [INT_MIN],INT_MAX=false);empty=false;null=panic/trap.
  `indexofabs(arr,v)->int` first i abs(x)==abs(v)|-1;-3+3 match 3 and -3;bool true=1 false=0, v=-1 finds first true;orig order kept;i64 abs INT_MIN=2147483648 distinct from INT_MAX ([INT_MIN],INT_MIN=0; [INT_MIN],INT_MAX=-1);empty=-1;null=panic/trap.
  `lastindexofabs(arr,v)->int` last i abs(x)==abs(v)|-1;-3+3 match 3 and -3;bool true=1 false=0, v=-1 finds last true;orig order kept;i64 abs INT_MIN=2147483648 distinct from INT_MAX ([INT_MIN,0,INT_MIN],INT_MIN=2; [INT_MIN],INT_MAX=-1);empty=-1;null=panic/trap.
  `varianceabs(arr)->int` population var of abs(x);(n*sum(ax*ax)-sum(ax)^2)/(n*n) trunc0;-3+3 together ([-3,3]=0);bool true=1 false=0 mixed=0;orig order kept;i64 abs INT_MIN=2147483648;i64 wraps;result i32 wraps ([INT_MIN,0]=0, [INT_MAX,0]=-1073741824);empty|null=panic/trap.
  `stddevabs(arr)->int` population;floor sqrt(varianceabs) like stddev/variance;var wraps i32 first, var<=0=0;-3+3 together ([-3,3]=0,[0,4]=2,[0,2]=1);bool true=1 false=0 mixed=0;orig order kept;i64 abs INT_MIN=2147483648;i64 wraps ([INT_MIN,0]=0,[INT_MAX,0]=0 var wraps neg);empty|null=panic/trap.

  `rmsabs(arr)->int` floor sqrt(sum(abs(x)^2)/n trunc0) like rms;mean<=0=0;[-3,4]=3,[3,4]=3,[-5]=5,[0,0]=0;bool true=1 false=0 mixed=0,[true,true]=1;orig order kept;i64 abs INT_MIN=2147483648;i64 wraps;result i32 wraps ([INT_MIN]=INT_MIN,[INT_MAX,0]=1518500249,[INT_MIN,0]=1518500249);empty|null=panic/trap.

  `sumsqabs(arr)->int` sum(abs(x)^2) like sumsq;[-3,4]=25,[3,4]=25,[-5]=25,[0,0]=0;bool true=1 false=0 mixed=2,[true,true,true]=3;orig order kept;i64 abs INT_MIN=2147483648;i64 wraps;result i32 wraps ([INT_MIN]=0,[INT_MAX,0]=1,[INT_MIN,0]=0);empty=0;null=panic/trap.

  `midrangeabs(arr)->int` (min(abs(x))+max(abs(x)))/2 trunc0;[-3,4]=3,[3,4]=3,[-5]=5,[0,0]=0;bool true=1 false=0 mixed=0,[true,true]=1;orig order kept;i64 abs INT_MIN=2147483648;result i32 wraps ([INT_MIN]=INT_MIN,[INT_MAX,0]=1073741823,[INT_MIN,0]=1073741824);empty|null=panic/trap.

  `meandevabs(arr)->int` meanabs_i64=trunc(sum(abs(x))/n) no i32 wrap;then trunc(sum(|abs(x)-meanabs|)/n);[0,4]=2,[0,-4,4,8]=2,[-3,4]=0,[3,4]=0,[-5]=0,[0,0]=0;bool true=1 false=0 mixed=0,[true,true]=0;orig order kept;i64 abs INT_MIN=2147483648;i64 sums wrap signed trunc div like meanabs;result i32 wraps ([INT_MIN]=0,[INT_MAX,0]=1073741823,[INT_MIN,0]=1073741824);empty|null=panic/trap.

  `madabs(arr)->int` center=medianabs_i64 no i32 wrap like meanabs in meandevabs (odd=middle abs,even=trunc mean of 2 middle abs);then median(|abs(x)-center|) same way in i64;[0,4]=2,[0,-4,4,8]=2,[0,0,-10]=0,[0,-3]=1,[-3,4]=0,[3,4]=0,[-5]=0,[0,0]=0;bool true=1 false=0 mixed=0,[true,true]=0;orig order kept;i64 abs INT_MIN=2147483648;result i32 wraps ([INT_MIN]=0,[INT_MIN,INT_MIN]=0,[INT_MAX,0]=1073741823,[INT_MIN,0]=1073741824);empty|null=panic/trap.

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

Without Nix, use GCC or Clang on x86-64 Linux with a GAS-compatible assembler.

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

In [`examples/beacon.paw`](examples/beacon.paw), two tracks become the
night watch call **pex i senis**. Run it with `./result/bin/paw run examples/beacon.paw`.

Run the native suite with a C compiler and Python 3. With Node.js on PATH
it also rebuilds WASM in a temporary directory and tests the browser,
games and native/WASM parity.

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

Use `pkgs.buildPawPackage` with the overlay, or
`pawlang.lib.buildPawPackage pkgs` with a plain package set.
See the [complete flake in PL and EN](docs/NATIVE.md#nix).

```nix
pkgs.buildPawPackage {
  pname = "swarm-manager";
  version = "0.1.0";
  src = ./examples;
  main = "swarm-manager.paw";
}
```

The repository builds this package with `nix build .#swarm-manager`.
The default source file is `main.paw`. Extra `nativeBuildInputs` are added
to the compiler toolchain. Run `nix flake check` to test both entry points
and the installed `paw` driver.

## nixpkgs

Proposed upstream layout, mirroring other language ecosystems:

- `pkgs/by-name/pa/pawlang/package.nix` — the compiler package
  (this repo's `package.nix`, with `strictDeps` /
  `__structuredAttrs` and a maintainer entry).
- `pkgs/build-support/build-paw-package/` — `buildPawPackage`,
  exposed from `pkgs/top-level/all-packages.nix` next to
  `buildGoPackage`, so any package can build PawLang programs.

## Memory safety (honest status)

The runtime (`runtime/runtime.c`) bounds-checks the accesses it
performs, and a violation panics loudly: a message on stderr and
exit code 1, never a silent out-of-bounds read or write.

Checked, with a panic on violation:

- Array read `a[i]` and write `a[i] = v`: negative index, index
  at or past the length, and indexing a null (uninitialised)
  array. The message names the index, the length and read/write,
  for example `pawlang: panic: array index 3 out of bounds
  (len 3) on read`.
- Array `push` growth (capacity doubling and allocation size are
  overflow-checked), `pop` from an empty or null array
  (`pawlang: panic: pop from empty array (len 0)`), `remove`
  with a negative, out-of-bounds or null-array index (same
  index/length message, ending `on remove`), `insert` with a
  negative, past-the-end (`i > len`) or null-array index
  (ending `on insert`; `i == len` appends), `reverse` on a
  null array (`pawlang: panic: reverse on null array`; empty
  and single-element arrays are no-ops), `contains` on a null
  array (`pawlang: panic: contains on null array`; empty is
  `false`), `index_of` on a null array
  (`pawlang: panic: index_of on null array`; empty is `-1`),
  `count` on a null array
  (`pawlang: panic: count on null array`; empty is `0`),
  `sum` on a null array
  (`pawlang: panic: sum on null array`; empty is `0`),
  `avg` on a null or empty array
  (`pawlang: panic: avg on null array` /
  `pawlang: panic: avg on empty array`),
  `median` on a null or empty array
  (`pawlang: panic: median on null array` /
  `pawlang: panic: median on empty array`),
  `product` on a null array
  (`pawlang: panic: product on null array`; empty is `1`,
  overflow wraps),
  `min` on a null or empty array
  (`pawlang: panic: min on null array` /
  `pawlang: panic: min on empty array`),
  `max` on a null or empty array
  (`pawlang: panic: max on null array` /
  `pawlang: panic: max on empty array`),
  `range` on a null or empty array
  (`pawlang: panic: range on null array` /
  `pawlang: panic: range on empty array`),
  `mode` on a null or empty array
  (`pawlang: panic: mode on null array` /
  `pawlang: panic: mode on empty array`),
  `unique` on a null array
  (`pawlang: panic: unique on null array`; empty is `0`),
  `variance` on a null or empty array
  (`pawlang: panic: variance on null array` /
  `pawlang: panic: variance on empty array`),
  `stddev` on a null or empty array
  (`pawlang: panic: stddev on null array` /
  `pawlang: panic: stddev on empty array`),
  `rms` on a null or empty array
  (`pawlang: panic: rms on null array` /
  `pawlang: panic: rms on empty array`),
  `sumsq` on a null array
  (`pawlang: panic: sumsq on null array`; empty is `0`),
  `sumabs` on a null array
  (`pawlang: panic: sumabs on null array`; empty is `0`),
  `meanabs` on a null or empty array
  (`pawlang: panic: meanabs on null array` /
  `pawlang: panic: meanabs on empty array`),
  `maxabs` on a null or empty array
  (`pawlang: panic: maxabs on null array` /
  `pawlang: panic: maxabs on empty array`),
  `minabs` on a null or empty array
  (`pawlang: panic: minabs on null array` /
  `pawlang: panic: minabs on empty array`),
  `argmaxabs` on a null or empty array
  (`pawlang: panic: argmaxabs on null array` /
  `pawlang: panic: argmaxabs on empty array`),
  `argminabs` on a null or empty array
  (`pawlang: panic: argminabs on null array` /
  `pawlang: panic: argminabs on empty array`),
  `medianabs` on a null or empty array
  (`pawlang: panic: medianabs on null array` /
  `pawlang: panic: medianabs on empty array`),
  `modeabs` on a null or empty array
  (`pawlang: panic: modeabs on null array` /
  `pawlang: panic: modeabs on empty array`),
  `rangeabs` on a null or empty array
  (`pawlang: panic: rangeabs on null array` /
  `pawlang: panic: rangeabs on empty array`),
  `productabs` on a null array
  (`pawlang: panic: productabs on null array`; empty is
  `1`, overflow wraps),
  `uniqueabs` on a null array
  (`pawlang: panic: uniqueabs on null array`; empty is
  `0`),
  `countabs` on a null array
  (`pawlang: panic: countabs on null array`; empty is
  `0`),
  `containsabs` on a null array
  (`pawlang: panic: containsabs on null array`; empty
  is false),
  `indexofabs` on a null array
  (`pawlang: panic: indexofabs on null array`; empty
  is `-1`),
  `lastindexofabs` on a null array
  (`pawlang: panic: lastindexofabs on null array`;
  empty is `-1`),
  `varianceabs` on a null or empty array
  (`pawlang: panic: varianceabs on null array` /
  `pawlang: panic: varianceabs on empty array`),
  `stddevabs` on a null or empty array
  (`pawlang: panic: stddevabs on null array` /
  `pawlang: panic: stddevabs on empty array`),
  `rmsabs` on a null or empty array
  (`pawlang: panic: rmsabs on null array` /
  `pawlang: panic: rmsabs on empty array`),
  `sumsqabs` on a null array
  (`pawlang: panic: sumsqabs on null array`; empty is
  `0`),
  `midrangeabs` on a null or empty array
  (`pawlang: panic: midrangeabs on null array` /
  `pawlang: panic: midrangeabs on empty array`),
  `meandevabs` on a null or empty array
  (`pawlang: panic: meandevabs on null array` /
  `pawlang: panic: meandevabs on empty array`),
  `madabs` on a null or empty array
  (`pawlang: panic: madabs on null array` /
  `pawlang: panic: madabs on empty array`),
  and `len`.
- String indexing `s[i]` and `char_at(s, i)`: negative index or
  index at or past the length panics with index and length.
  This is a behaviour change: `char_at` used to return 0.
- `substr(s, start, len)`: negative start, negative length, or a
  start past the end of the string panics. A length that runs
  past the end still clamps to the end of the string (slicing
  semantics the compiler lexer relies on), so
  `substr("paw", 1, 100)` is `"aw"` and `substr("paw", 3, 5)`
  is `""`.
- `chr(c)` outside the byte range 0..255, and `read_bytes(n)`
  with a negative or impossibly large count.
- Every runtime allocation: size multiplication overflow and
  malloc failure panic instead of dereferencing NULL.

Not memory safe yet, honestly:

- No garbage collector and no ownership or borrow tracking;
  strings and arrays are leaked by design (fine for short-lived
  agent tools, not fine for long-running ones).
- Panic messages carry the index and length but no PawLang
  source file or line, because the code generator does not pass
  source locations to the runtime yet.
- `arg(i)` still returns `""` for a missing argument instead of
  panicking; existing programs, including `pawc` itself, probe
  arguments that way. `len` of an uninitialised (null) array is
  0, although indexing or pushing it panics.
- Integer arithmetic overflow in PawLang code itself is not
  checked by this runtime work, and `exec` is a plain shell
  escape hatch, not a sandbox.

Proof: `tests/bounds_test.sh` (also run by `tests/run.sh`)
compiles valid and out-of-bounds PawLang programs from
`tests/bounds/` plus a direct C harness for `pop`, null arrays
and overflow-sized requests, and asserts exit code 1 with the
exact panic message, so a segfault would fail the test.

## WebAssembly backend and TempleOS Paw

`wasm/pawc-wasm.paw` is a second code generator, written in
PawLang, emitting WebAssembly text (WAT) instead of x86-64
assembly. `wasm/wat2wasm.mjs` is a tiny original assembler for
exactly that subset, so PawLang programs become real binary
`.wasm`. No LLVM, no Emscripten, no transpiling to JavaScript.

```sh
sh wasm/build.sh
node tests/wasm_test.mjs
```

Supported subset, honestly: int/bool (i32), locals, globals,
if/else, while, recursion, bitwise operators, line-based
`include "file.paw";`, and host builtins `fb_pixel`, `fb_clear`,
`key_poll`, `rand_below`, `peek`, `poke`, `peek8`, `poke8`,
`beep`, `timer_now_s`, `timer_ms`, `str_ptr`. Arrays work too,
nested included (`int[][]`, `string[][]`, `bool[][]`, deeper):
literals, index read/write at every level, `len`,
`push`/`pop`/`remove`/`insert`/`reverse`/`contains`/`index_of`/`count`/`sum`/`avg`/`median`/`product`/`min`/`max`/`range`/`mode`/`unique`/`variance`/`stddev`/`rms`/`sumsq`/`sumabs`/`meanabs`/`maxabs`/`minabs`/`argmin`/`argmax`/`argmaxabs`/`argminabs`/`medianabs`/`modeabs`/`rangeabs`/`productabs`/`uniqueabs`/`countabs`/`countgt`/`countlt`/`containsabs`/`indexofabs`/`lastindexofabs`/`varianceabs`/`stddevabs`/`rmsabs`/`sumsqabs`/`midrangeabs`/`meandevabs`/`madabs`
(`pop`/`remove`
return the element type; `remove` shifts left, `insert`
shifts right and appends at `i == len`, `reverse` reverses
in place with empty/single as no-ops, `contains` tests
membership, `index_of` the first index or `-1` and `count`
the number of matches (strings
by content, nested by identity, empty false/-1/0), `sum`
the `int[]`/`bool[]` total (empty 0), `avg` the
truncating mean (empty traps) and `median` the middle
value, even length the truncating mean of the two middles
without reordering the original (empty traps), `product`
the `int[]`/`bool[]` product (empty 1, false/0 zeroes it,
overflow wraps in i32), `min` the smallest
`int[]`/`bool[]` element (empty traps), `max` the
largest `int[]`/`bool[]` element (empty traps) and
`range` max minus min (empty traps, overflow wraps) and
`mode` the most frequent element, tie smallest, without
reordering the original (empty traps), `unique` the
number of distinct elements without reordering the
original (empty 0) and `variance` the population
variance by the exact `i64` formula
`(n*sum(x*x) - sum(x)^2) / (n*n)` truncating toward
zero without reordering the original (`i64`
intermediates wrap, result wraps in `i32`, empty
traps) and `stddev` the population standard deviation
as the integer floor square root of that variance
(`0` when the variance is `0` or wraps negative,
without reordering the original, empty traps) and
`rms` the root mean square as the integer floor square
root of `sum(x*x)/n` truncating toward zero (`0` when
the mean of squares is `0` or wraps negative, `i64`
intermediates wrap, without reordering the original,
empty traps) and
`sumsq` the sum of squares `sum(x*x)` (`i64`
intermediates wrap, result wraps in `i32`, without
reordering the original, empty 0) and
`sumabs` the sum of absolute values `sum(abs(x))`
(each element widened to `i64` before `abs`, so
`abs(INT_MIN)` is `2147483648` there, `i64`
intermediates wrap, result wraps in `i32`, without
reordering the original, empty 0) and
`meanabs` the mean of absolute values
`sum(abs(x))/len` truncating toward zero (each element
widened to `i64` before `abs`, so `abs(INT_MIN)` is
`2147483648` there, `i64` intermediates wrap and a
wrapped-negative total still divides truncating toward
zero, result wraps in `i32`, without reordering the
original, empty traps) and
`maxabs` the maximum absolute value `max(abs(x))`
(each element widened to `i64` before `abs`, so
`abs(INT_MIN)` is `2147483648` there, result wraps in
`i32`, without reordering the original, empty traps) and
`minabs` the minimum absolute value `min(abs(x))`
(each element widened to `i64` before `abs`, so
`abs(INT_MIN)` is `2147483648` there, result wraps in
`i32`, without reordering the original, empty traps) and
`argmin` the first index of the smallest element (ties
keep the first index, without reordering the original,
empty traps) and
`argmax` the first index of the largest element (ties
keep the first index, without reordering the original,
empty traps) and
`argmaxabs` the first index of the element with the
largest absolute value (each element widened to `i64`
before `abs`, so `abs(INT_MIN)` is `2147483648` there
and wins over `INT_MAX`, ties keep the first index,
without reordering the original, empty traps) and
`argminabs` the first index of the element with the
smallest absolute value (each element widened to
`i64` before `abs`, so `abs(INT_MIN)` is `2147483648`
there, so `INT_MIN` loses to `0` and `INT_MAX` wins
over `INT_MIN`, ties keep the first index, without
reordering the original, empty traps) and
`medianabs` the median of the absolute values (odd
length the middle absolute value, even length the
truncating mean of the two middle absolute values
computed in `i64`, each element widened to `i64`
before `abs`, so `abs(INT_MIN)` is `2147483648`
there and the result wraps in `i32`, so a lone
`INT_MIN` and `[INT_MIN, INT_MIN]` give `INT_MIN`
back and `[INT_MIN, 0]` gives `1073741824`, without
reordering the original, empty traps) and
`modeabs` the most frequent absolute value (so `-3`
and `3` count together, the result is the absolute
value itself, ties go to the smallest absolute
value, each element widened to `i64` before `abs`,
so `abs(INT_MIN)` is `2147483648` there and the
result wraps in `i32`, so a lone `INT_MIN` gives
`INT_MIN` back and `[INT_MIN, INT_MAX]` gives
`INT_MAX`, without reordering the original, empty
traps) and
`rangeabs` max absolute value minus min absolute
value (a single element gives `0`, each element
widened to `i64` before `abs`, so `abs(INT_MIN)` is
`2147483648` there and the difference wraps in
`i32`, so `[INT_MIN, 0]` gives `INT_MIN` back and
`[INT_MIN, INT_MAX]` gives `1`, without reordering
the original, empty traps) and
`productabs` the product of the absolute values
(each element widened to `i64` before `abs`, so
`abs(INT_MIN)` is `2147483648` there, multiplication
wraps and the result wraps in `i32`, so a lone
`INT_MIN` gives `INT_MIN` back, `[-2, 3]` gives `6`
and `[0, -5]` gives `0`, without reordering the
original, empty 1) and
`uniqueabs` the number of distinct absolute values
(each element widened to `i64` before `abs`, so
`abs(INT_MIN)` is `2147483648` there and stays
distinct from `INT_MAX`, `-3` and `3` count once,
without reordering the original, empty 0) and
`countabs` the number of elements whose absolute
value equals `abs(value)` (each element and the
value widened to `i64` before `abs`, so
`abs(INT_MIN)` is `2147483648` there and stays
distinct from `INT_MAX`, `-3` and `3` both match
value `3` and value `-3`, `countabs(boolarr, -1)`
counts the trues, without reordering the original,
empty 0) and
`containsabs` true if some element has absolute
value equal to `abs(value)` (each element and the
value widened to `i64` before `abs`, so
`abs(INT_MIN)` is `2147483648` there and stays
distinct from `INT_MAX`, `-3` and `3` both match
value `3` and value `-3`, `containsabs(boolarr, -1)`
is true when some element is true, without
reordering the original, empty false) and
`indexofabs` the first index whose element has
absolute value equal to `abs(value)`, or `-1` (each
element and the value widened to `i64` before `abs`,
so `abs(INT_MIN)` is `2147483648` there and stays
distinct from `INT_MAX`, `-3` and `3` both match
value `3` and value `-3`, `indexofabs(boolarr, -1)`
finds the first true, without reordering the
original, empty `-1`) and
`lastindexofabs` the last index whose element has
absolute value equal to `abs(value)`, or `-1` (each
element and the value widened to `i64` before `abs`,
so `abs(INT_MIN)` is `2147483648` there and stays
distinct from `INT_MAX`, `-3` and `3` both match
value `3` and value `-3`, `lastindexofabs(boolarr,
-1)` finds the last true, without reordering the
original, empty `-1`) and
`varianceabs` the population variance of the absolute
values by the exact `i64` formula
`(n*sum(ax*ax) - sum(ax)^2) / (n*n)` truncating
toward zero (each element widened to `i64` before
`abs`, so `abs(INT_MIN)` is `2147483648` there, `-3`
and `3` count together so `[-3, 3]` is `0`, without
reordering the original, empty/null trap) and
`stddevabs` the population standard deviation of the
absolute values as the integer floor square root of
that variance exactly like `stddev` over `variance`
(each element widened to `i64` before `abs`, so
`abs(INT_MIN)` is `2147483648` there, `-3` and `3`
count together so `[-3, 3]` is `0`, `[0, 4]` is `2`
and `[0, 2]` is `1`, the variance wraps in `i32`
first and `0` or negative gives `0`, without
reordering the original, empty/null trap) and
`rmsabs` the root mean square of the absolute
values as the integer floor square root of
`sum(abs(x)^2)/n` truncating toward zero exactly
like `rms` (each element widened to `i64` before
`abs`, so `abs(INT_MIN)` is `2147483648` there,
`[-3, 4]` is `3`, `[3, 4]` is `3`, `[-5]` is `5`,
`[0, 0]` is `0`, mixed `bool[]` is `0` and
`[true, true]` is `1`, `0` when the mean of squares
is `0` or wraps negative, `i64` intermediates wrap
like `rms` and the result wraps in `i32` so
`[INT_MIN]` is `INT_MIN`, `[INT_MAX, 0]` is
`1518500249` and `[INT_MIN, 0]` is `1518500249`,
without reordering the original, empty/null trap) and
`sumsqabs` the sum of squares of the absolute values
`sum(abs(x)^2)` exactly like `sumsq` (each element
widened to `i64` before `abs`, so `abs(INT_MIN)` is
`2147483648` there, `[-3, 4]` is `25`, `[3, 4]` is
`25`, `[-5]` is `25`, `[0, 0]` is `0`, mixed `bool[]`
is `2` and `[true, true, true]` is `3`, `i64`
intermediates wrap like `sumsq` and the result wraps
in `i32` so `[INT_MIN]` is `0`, `[INT_MAX, 0]` is `1`
and `[INT_MIN, 0]` is `0`, without reordering the
original, empty 0, null trap) and
`midrangeabs` the midrange of the absolute values
`(min(abs(x)) + max(abs(x))) / 2` truncating toward
zero (each element widened to `i64` before `abs`, so
`abs(INT_MIN)` is `2147483648` there, `[-3, 4]` is
`3`, `[3, 4]` is `3`, `[-5]` is `5`, `[0, 0]` is `0`,
mixed `bool[]` is `0` and `[true, true]` is `1`, the
result wraps in `i32` so `[INT_MIN]` is `INT_MIN`,
`[INT_MAX, 0]` is `1073741823` and `[INT_MIN, 0]` is
`1073741824`, without reordering the original,
empty/null trap) and
`meandevabs` the mean absolute deviation of the
absolute values, first `meanabs` kept in `i64` as
`trunc(sum(abs(x))/n)` without the `i32` wrap, then
`trunc(sum(|abs(x)-meanabs|)/n)` (each element
widened to `i64` before `abs`, so `abs(INT_MIN)` is
`2147483648` there, `[0, 4]` is `2`, `[0, -4, 4, 8]`
is `2`, `[-3, 4]` is `0`, `[3, 4]` is `0`, `[-5]` is
`0`, `[0, 0]` is `0`, mixed `bool[]` is `0` and
`[true, true]` is `0`, both `i64` sums wrap with
signed truncating division like `meanabs` and the
result wraps in `i32` so `[INT_MIN]` is `0`,
`[INT_MAX, 0]` is `1073741823` and `[INT_MIN, 0]` is
`1073741824`, without reordering the original,
empty/null trap) and
`madabs` the median absolute deviation of the
absolute values, `median(|abs(x)-center|)` where
`center` is `medianabs` kept in `i64` without the
`i32` wrap like `meanabs` in `meandevabs`, then the
median of the deviations the same way in `i64`
(each element widened to `i64` before `abs`, so
`abs(INT_MIN)` is `2147483648` there, `[0, 4]` is
`2`, `[0, -4, 4, 8]` is `2`, `[0, 0, -10]` is `0`,
`[0, -3]` is `1`, `[-3, 4]` is `0`, `[3, 4]` is
`0`, `[-5]` is `0`, `[0, 0]` is `0`, mixed `bool[]`
is `0` and `[true, true]` is `0`, the result wraps
in `i32` so `[INT_MIN]` is `0`, `[INT_MIN, INT_MIN]`
is `0`, `[INT_MAX, 0]` is `1073741823` and
`[INT_MIN, 0]` is `1073741824`, without reordering
the original, empty/null trap);
null/out-of-bounds
traps) with
doubling growth, row aliasing, array params/returns/globals, on
a bump heap at 65536..16777216 (256 pages) in linear
memory (leaked by design, like the x86-64 runtime);
out-of-bounds and null-array access trap, mirroring the x86-64
panic, and `len` of a null array is 0. Strings are values too:
variables/params/returns/globals, `+` concat, `==`/`!=`, `len`,
`s[i]`/`char_at`, `substr`, `chr`, `int_to_str`, `str_to_int`,
print of any string expression. They are NUL-terminated byte
strings exactly like the x86-64 runtime (`len` counts bytes,
`chr(0)` is `""`, null reads as `""`), allocated on the same
bump heap; string bounds trap mirrors the x86-64 panic. Parity
proof: `wasm/examples/arrays.paw`, `wasm/examples/strings.paw`
and `wasm/examples/nested.paw` (same source, both backends) plus
`sh tests/wasm_arrays_parity.sh`, `sh tests/wasm_strings_parity.sh`
and `sh tests/wasm_nested_parity.sh`, which diff native stdout
against wasm stdout byte for byte. Host environment builtins work
too: `getenv` (missing name is `""`), `arg_count`, `arg(i)`
(missing or negative index is `""`) and `write_stdout` (no
newline), via `env_len`/`env_copy`, `arg_len`/`arg_copy` and
`write_stdout` host imports emitted only into modules that call
them, so older hosts keep loading the other modules. Parity
proof: `wasm/examples/hostenv.paw` plus
`sh tests/wasm_hostenv_parity.sh` with the same env var and argv
on both backends. Stdin builtins work too: `read_line` (strips
trailing CR/LF, an empty line is `""` without EOF), `read_bytes(n)`
(short only at EOF, which it then sets; `read_bytes(0)` is `""`
and leaves EOF alone; a negative count traps before the host is
called, mirroring the native panic) and `stdin_eof`, via
`stdin_read_line_len`/`stdin_read_bytes_len` (consume and stash),
`stdin_copy` and `stdin_eof` host imports emitted only into
modules that call them. The wrappers validate the host-returned
length before copying, so a lying host cannot write past the heap
allocation. Parity proof: `wasm/examples/stdin.paw` plus
`sh tests/wasm_stdin_parity.sh` with identical stdin bytes on
both backends. File and exec builtins work too: `read_file`
(traps on a null path or any host read error, mirroring the
native `exit(1)`), `write_file` (1 on a null path without
calling the host, otherwise the host 0/1 normalized so no other
code can be invented) and `exec` (null command reads as `""`;
the result must be -1 or 0..255, anything else traps), via
`file_read_len` (read and stash, -1 on error), `file_copy`,
`file_write` and `exec` host imports emitted only into modules
that call them. Parity proof: `wasm/examples/files.paw` plus
`sh tests/wasm_files_parity.sh`, which diffs native against wasm
stdout and the files both runs leave behind. That completes the
native builtin set on wasm; a host that cannot do files/exec
does not provide the imports and such modules fail to load.

`lib/strings.paw` provides `trim(s)`, which removes ASCII space and bytes
9–13 from both ends. It preserves interior bytes and non-ASCII whitespace,
including UTF-8; null strings behave as empty strings. Wasm programs can
include it directly (it is also included by `wasm/stdlib.paw`); for native
programs, prepend its source to the program before compilation, since the
native compiler does not expand `include` directives.

`repeat(s, count)` repeats a string, for example `repeat("paw", 3)` returns
`"pawpawpaw"`. It returns an empty string for a nonpositive count, empty or
null input, or a result exceeding 4096 bytes. The limit counts UTF-8 bytes,
and results exactly 4096 bytes long are accepted.

`wasm/stdlib.paw` is the PawLang scene stdlib games include:
the closed 16-color palette (`pal16`), shapes, `tween`/`pulse`,
particles, the beep event table with throttling and mute, seeded
xorshift RNG, the Warsaw-date oracle, a DolDoc renderer with
inline colors, and the 24 s cloud timer. Design and limits:
`docs/PRETTY-PAWLANG.md`. Parity probes: `wasm/examples/gaps.paw`.

`templeos-paw/` is TempleOS Paw rewritten in PawLang on wasm,
with Snake and Puppygirl vs Jelenie bundled as PawLang game
cores, drawing only with `pal16`; the browser host only provides
framebuffer, keys, random, print, a beep player and two clocks.
Plan and limits: `docs/WASM-TEMPLEOS-PLAN.md`.

`browser/` is PawBrowser, a web browser written in PawLang on
wasm: HTML parser subset, DOM, word-wrap layout, link hit
testing and relative URL resolution, address bar editor and all
rendering in `browser/browser.paw`, CSS subset in
`browser/css.paw`, and a JavaScript engine (lexer, parser,
interpreter) in `browser/js.paw`, all PawLang; the host page
only fetches bytes, blits pixels and forwards input. Live:
https://antlerpaw.github.io/pawlang/browser/ - details and
honest gaps (JS/CSS subsets, CORS, 12 KB cap) in
`browser/README.md`. New wasm builtin `str_from_buf(ptr, len)`
copies bytes out of linear memory into a string. PL:
przegladarka w PawLang z CSS i silnikiem JS. SZ: c!PawBrowser
PL;host=fetch+fb;CSS+JS PL;CORS ER honest

## Limitations (honest list)

- x86-64 Linux for the main backend (GAS assembly), plus the
  WASM pilot backend above with its own honest subset.
- No garbage collector; strings and arrays are leaked by design
  (fine for short-lived agent tools). Bounds checking is in, see
  Memory safety above for what is and is not checked.
- Single-file programs, no modules yet.
- Native local names are scoped to blocks. Reusing a name in disjoint
  blocks is allowed. Redeclaring an active local or parameter is an error.
- The native compiler checks explicit returns but does not prove all paths
  return a value. Falling off the end of a function still returns zero.
- Max 6 function arguments (register calling convention).
- The native compiler joins assembly lines in pairs. Intermediate strings
  stay allocated until exit. The fixed-point test runs under a 128 MiB
  virtual memory limit on Linux.

## License

MIT. Merry Christmas! 🎄
