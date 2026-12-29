#!/usr/bin/env node
// wat2wasm.mjs - tiny original WAT assembler for the subset that
// pawc-wasm.paw emits. No LLVM, no wabt, no dependencies.
// Unsupported input dies loudly instead of being silently miscompiled.
import { readFileSync, writeFileSync } from "node:fs";

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error("usage: wat2wasm.mjs <input.wat> <output.wasm>");
  process.exit(1);
}

function tokenize(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "(" && src[i + 1] === ";") {
      let depth = 1; i += 2;
      while (i < src.length && depth > 0) {
        // Skip both chars of "(;" and ";)", or the closing paren
        // leaks into the token stream as a stray ")".
        if (src[i] === "(" && src[i + 1] === ";") { depth++; i += 2; }
        else if (src[i] === ";" && src[i + 1] === ")") { depth--; i += 2; }
        else i++;
      }
      continue;
    }
    if (c === "(" || c === ")") { toks.push(c); i++; continue; }
    if (c === '"') {
      let j = i + 1; const bytes = [];
      while (src[j] !== '"') {
        if (src[j] === "\\") {
          const n = src[j + 1];
          if (n === "n") { bytes.push(10); j += 2; }
          else if (n === "t") { bytes.push(9); j += 2; }
          else if (n === "r") { bytes.push(13); j += 2; }
          else if (n === '"') { bytes.push(34); j += 2; }
          else if (n === "\\") { bytes.push(92); j += 2; }
          else if (/[0-9a-fA-F]/.test(n) && /[0-9a-fA-F]/.test(src[j + 2])) {
            bytes.push(parseInt(src.slice(j + 1, j + 3), 16)); j += 3;
          } else throw new Error("bad string escape \\" + n);
        } else { bytes.push(src.charCodeAt(j) & 0xff); j++; }
      }
      toks.push({ str: bytes });
      i = j + 1;
      continue;
    }
    let j = i;
    while (j < src.length && !/[\s()]/.test(src[j])) j++;
    toks.push(src.slice(i, j));
    i = j;
  }
  return toks;
}

function parse(toks) {
  let pos = 0;
  function expr() {
    const t = toks[pos++];
    if (t === "(") {
      const list = [];
      while (toks[pos] !== ")") {
        if (pos >= toks.length) throw new Error("unterminated (");
        list.push(expr());
      }
      pos++;
      return list;
    }
    if (t === ")") throw new Error("unexpected )");
    return t;
  }
  const root = expr();
  if (pos !== toks.length) throw new Error("trailing tokens after module");
  return root;
}

const uleb = (n) => {
  const out = [];
  do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 0x80; out.push(b); } while (n);
  return out;
};
const sleb = (n) => {
  // BigInt so i64.const past i32 range (rms hi bound
  // 2147483648) encodes correctly, not via 32-bit shifts.
  const out = [];
  let v = BigInt(n);
  let more = true;
  while (more) {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if ((v === 0n && !(b & 0x40)) || (v === -1n && (b & 0x40))) more = false;
    else b |= 0x80;
    out.push(b);
  }
  return out;
};
const vec = (items) => [...uleb(items.length), ...items.flat()];
const nameBytes = (s) => {
  const b = [...Buffer.from(s, "utf8")];
  return [...uleb(b.length), ...b];
};
const section = (id, body) => [id, ...uleb(body.length), ...body];

const OPS = {
  "unreachable": [0x00], "nop": [0x01], "return": [0x0f],
  "drop": [0x1a],
  "i32.load": [0x28, 2, 0], "i32.store": [0x36, 2, 0],
  "i32.eqz": [0x45], "i32.eq": [0x46], "i32.ne": [0x47],
  "i32.lt_s": [0x48], "i32.gt_s": [0x4a], "i32.le_s": [0x4c],
  "i32.ge_s": [0x4e],
  "i32.add": [0x6a], "i32.sub": [0x6b], "i32.mul": [0x6c],
  "i32.div_s": [0x6d], "i32.rem_s": [0x6f],
  "i32.and": [0x71], "i32.or": [0x72], "i32.xor": [0x73],
  "i32.shl": [0x74], "i32.shr_s": [0x75], "i32.shr_u": [0x76],
  "i32.div_u": [0x6e], "i32.rem_u": [0x70],
  "i32.load8_u": [0x2d, 0, 0], "i32.store8": [0x3a, 0, 0],
  "i32.lt_u": [0x49], "i32.gt_u": [0x4b],
  "i32.le_u": [0x4d], "i32.ge_u": [0x4f],
  "i64.add": [0x7c], "i64.sub": [0x7d], "i64.mul": [0x7e],
  "i64.div_s": [0x7f], "i64.eqz": [0x50], "i64.eq": [0x51],
  "i64.lt_s": [0x53],
  "i64.gt_s": [0x55], "i64.le_s": [0x57],
  "i32.wrap_i64": [0xa7], "i64.extend_i32_s": [0xac],
};

const mod = parse(tokenize(readFileSync(input, "utf8")));
if (!Array.isArray(mod) || mod[0] !== "module") throw new Error("expected (module ...)");

const types = [];           // {params:[], results:[]}
const typeIndex = (params, results) => {
  const key = params.join(",") + "->" + results.join(",");
  let idx = types.findIndex((t) => t.key === key);
  if (idx < 0) { types.push({ key, params, results }); idx = types.length - 1; }
  return idx;
};
const imports = [];         // {mod, name, typeIdx, funcName}
const funcs = [];           // {name, exportName, typeIdx, locals, body}
const globals = [];         // {name, init}
const exportsList = [];     // {name, kind, index}
let memoryPages = 0;
const datas = [];           // {offset, bytes}
const funcIndexByName = new Map();
const globalIndexByName = new Map();

function sigOf(field) {
  const params = [], results = [];
  for (const item of field) {
    // Header only: stop at the first body instruction so a block
    // type (result i32) after if/block is not read as a fn result.
    if (typeof item === "string" && !item.startsWith("$") &&
        item !== "func") break;
    if (Array.isArray(item) && item[0] !== "param" &&
        item[0] !== "result" && item[0] !== "export" &&
        item[0] !== "local") break;
    if (Array.isArray(item) && item[0] === "param") {
      for (const t of item.slice(1)) {
        if (t !== "i32") throw new Error("only i32 params supported");
        params.push(0x7f);
      }
    }
    if (Array.isArray(item) && item[0] === "result") {
      for (const t of item.slice(1)) {
        if (t !== "i32") throw new Error("only i32 results supported");
        results.push(0x7f);
      }
    }
  }
  return { params, results };
}

// First pass: declarations, so calls can resolve forward references.
for (const field of mod.slice(1)) {
  if (!Array.isArray(field)) throw new Error("bad module field");
  const kind = field[0];
  if (kind === "import") {
    const [, m, n, desc] = field;
    if (desc[0] !== "func") throw new Error("only func imports supported");
    const { params, results } = sigOf(desc);
    const idx = imports.length + funcs.length;
    if (typeof desc[1] === "string" && desc[1].startsWith("$")) {
      funcIndexByName.set(desc[1], idx);
    }
    imports.push({
      mod: m.str ? Buffer.from(m.str).toString() : m,
      name: n.str ? Buffer.from(n.str).toString() : n,
      typeIdx: typeIndex(params, results),
    });
  } else if (kind === "memory") {
    for (const item of field.slice(1)) {
      if (Array.isArray(item) && item[0] === "export") {
        exportsList.push({ name: Buffer.from(item[1].str).toString(), kind: 2, index: 0 });
      } else if (typeof item === "string") memoryPages = parseInt(item, 10);
    }
  } else if (kind === "global") {
    const gname = field[1];
    const initExpr = field[field.length - 1];
    if (!Array.isArray(initExpr) || initExpr[0] !== "i32.const") {
      throw new Error("global init must be i32.const");
    }
    globalIndexByName.set(gname, globals.length);
    globals.push({ name: gname, init: parseInt(initExpr[1], 10) });
  } else if (kind === "func") {
    const fname = field[1];
    const { params, results } = sigOf(field);
    let exportName = null;
    const locals = [];
    const body = [];
    let inBody = false;
    for (const item of field.slice(2)) {
      if (!inBody && Array.isArray(item) && item[0] === "export") {
        exportName = Buffer.from(item[1].str).toString();
      } else if (!inBody && Array.isArray(item) && (item[0] === "param" || item[0] === "result")) {
        // handled by sigOf; only in the header, a (result ...) after
        // block/loop/if in the body is a block type, not a header
      } else if (!inBody && Array.isArray(item) && item[0] === "local") {
        for (const t of item.slice(1)) {
          if (t === "i32") locals.push(0x7f);
          else if (t === "i64") locals.push(0x7e);
          else throw new Error("only i32/i64 locals supported");
        }
      } else { inBody = true; body.push(item); }
    }
    const idx = imports.length + funcs.length;
    funcIndexByName.set(fname, idx);
    if (exportName) exportsList.push({ name: exportName, kind: 0, index: idx });
    funcs.push({
      name: fname, typeIdx: typeIndex(params, results),
      nparams: params.length, locals, body,
    });
  } else if (kind === "data") {
    const [, offsetExpr, dataStr] = field;
    if (!Array.isArray(offsetExpr) || offsetExpr[0] !== "i32.const") {
      throw new Error("data offset must be i32.const");
    }
    datas.push({ offset: parseInt(offsetExpr[1], 10), bytes: dataStr.str });
  } else {
    throw new Error("unsupported module field: " + kind);
  }
}

function encodeBody(fn) {
  const out = [];
  const items = fn.body;
  let i = 0;
  while (i < items.length) {
    const item = items[i++];
    if (Array.isArray(item)) throw new Error("folded instructions not supported: " + item[0]);
    if (item === "block" || item === "loop" || item === "if") {
      let blockType = 0x40;
      if (Array.isArray(items[i]) && items[i][0] === "result") {
        if (items[i][1] !== "i32") throw new Error("only i32 block result");
        blockType = 0x7f;
        i++;
      }
      out.push(item === "block" ? 0x02 : item === "loop" ? 0x03 : 0x04, blockType);
    } else if (item === "else") out.push(0x05);
    else if (item === "end") out.push(0x0b);
    else if (item === "br" || item === "br_if") {
      out.push(item === "br" ? 0x0c : 0x0d, ...uleb(parseInt(items[i++], 10)));
    } else if (item === "call") {
      const target = items[i++];
      if (!funcIndexByName.has(target)) throw new Error("unknown func " + target);
      out.push(0x10, ...uleb(funcIndexByName.get(target)));
    } else if (item === "local.get" || item === "local.set" || item === "local.tee") {
      const idx = parseInt(items[i++], 10);
      out.push(item === "local.get" ? 0x20 : item === "local.set" ? 0x21 : 0x22, ...uleb(idx));
    } else if (item === "global.get" || item === "global.set") {
      const gname = items[i++];
      if (!globalIndexByName.has(gname)) throw new Error("unknown global " + gname);
      out.push(item === "global.get" ? 0x23 : 0x24, ...uleb(globalIndexByName.get(gname)));
    } else if (item === "i32.const") {
      out.push(0x41, ...sleb(parseInt(items[i++], 10)));
    } else if (item === "i64.const") {
      out.push(0x42, ...sleb(parseInt(items[i++], 10)));
    } else if (OPS[item]) out.push(...OPS[item]);
    else throw new Error("unsupported instruction: " + item);
  }
  out.push(0x0b); // end func
  // Local declarations: run-length groups by type (i32/i64).
  const localDecls = [];
  for (const t of fn.locals) {
    const last = localDecls[localDecls.length - 1];
    if (last && last.type === t) last.count++;
    else localDecls.push({ count: 1, type: t });
  }
  const localDeclBytes = localDecls.map((g) => [...uleb(g.count), g.type]);
  const body = [...vec(localDeclBytes), ...out];
  return [...uleb(body.length), ...body];
}

const bytes = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
if (types.length) {
  bytes.push(...section(1, vec(types.map((t) =>
    [0x60, ...vec(t.params.map((p) => [p])), ...vec(t.results.map((r) => [r]))]))));
}
if (imports.length) {
  bytes.push(...section(2, vec(imports.map((im) =>
    [...nameBytes(im.mod), ...nameBytes(im.name), 0x00, ...uleb(im.typeIdx)]))));
}
if (funcs.length) {
  bytes.push(...section(3, vec(funcs.map((f) => uleb(f.typeIdx)))));
}
if (memoryPages) {
  bytes.push(...section(5, vec([[0x00, ...uleb(memoryPages)]])));
}
if (globals.length) {
  bytes.push(...section(6, vec(globals.map((g) =>
    [0x7f, 0x01, 0x41, ...sleb(g.init), 0x0b]))));
}
if (exportsList.length) {
  bytes.push(...section(7, vec(exportsList.map((e) =>
    [...nameBytes(e.name), e.kind, ...uleb(e.index)]))));
}
if (funcs.length) {
  bytes.push(...section(10, vec(funcs.map(encodeBody))));
}
if (datas.length) {
  bytes.push(...section(11, vec(datas.map((d) =>
    [0x00, 0x41, ...sleb(d.offset), 0x0b, ...uleb(d.bytes.length), ...d.bytes]))));
}
writeFileSync(output, Buffer.from(bytes));
console.log(`wat2wasm: ${input} -> ${output} (${bytes.length} bytes, ${funcs.length} funcs, ${imports.length} imports)`);
