// PawBrowser tests: HTML parser, DOM, layout, links, address bar
// - all in PawLang (browser/browser.paw -> browser/browser.wasm).
// The fake host only records pixels and writes fetched bytes into
// the input buffer, exactly like browser/index.html.
import { readFileSync } from "node:fs";
import assert from "node:assert";

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("ok - " + name);
}

const pixels = new Map();
let memory = null;
const env = {
  print_i32: () => {},
  print_str: () => {},
  fb_pixel: (x, y, c) => pixels.set(x + "," + y, c),
  fb_clear: (c) => { pixels.clear(); pixels.set("clear", c); },
  key_poll: () => 0,
  rand_below: (n) => 0,
  beep: () => {},
  timer_now_s: () => 0,
  timer_ms: () => 0,
};
const { instance } = await WebAssembly.instantiate(
  readFileSync("browser/browser.wasm"), { env });
memory = instance.exports.memory;
const ex = instance.exports;

function cstr(ptr) {
  const bytes = new Uint8Array(memory.buffer);
  let end = ptr;
  while (bytes[end] !== 0) end++;
  return new TextDecoder().decode(bytes.subarray(ptr, end));
}
function loadHtml(html) {
  const bytes = new TextEncoder().encode(html);
  new Uint8Array(memory.buffer).set(bytes, ex.browser_input_ptr());
  return ex.browser_load_buf(bytes.length);
}
function setUrl(u) {
  const bytes = new TextEncoder().encode(u + "\0");
  const ptr = ex.browser_input_ptr() + ex.browser_input_cap();
  new Uint8Array(memory.buffer).set(bytes, ptr);
  return ex.browser_set_url(ptr);
}
function type(s) {
  for (const ch of s) ex.frame(0, ch.charCodeAt(0));
}

check("main boots to paw://home", () => {
  assert.equal(ex.main(), 0);
  assert.equal(cstr(ex.browser_url()), "paw://home");
  assert.equal(cstr(ex.browser_title()), "PawBrowser home");
  assert.equal(ex.browser_need_fetch(), 0);
});
check("home has links and lines", () => {
  assert.ok(ex.browser_link_count() >= 4);
  assert.ok(ex.browser_line_count() > 8);
  assert.equal(cstr(ex.browser_link_href(4)), "https://www.google.com/");
  assert.equal(cstr(ex.browser_link_href(5)), "https://example.com/");
});
check("render paints pixels", () => {
  pixels.clear();
  ex.frame(0, 0);
  assert.ok(pixels.size > 5000, "pixels=" + pixels.size);
});

const PAGE = `<html><head><title>Test &amp; Page</title>
<style>p{color:red}</style><script>alert("x")</script></head>
<body><h1>Hello   Paw</h1><p>First &lt;para&gt; with
<a href="/abs">absolute</a> and <a href="rel/page.html">relative</a>
and <a href="../up.html">up</a>.</p>
<ul><li>one</li><li>two &quot;quoted&quot;</li></ul>
<img alt="a paw"><hr><!-- hidden --><p>tail&nbsp;end</p>
</body></html>`;
check("parser: title, entities, script/style skipped", () => {
  setUrl("https://example.com/dir/index.html");
  loadHtml(PAGE);
  assert.equal(cstr(ex.browser_title()), "Test & Page");
  const texts = [];
  for (let i = 0; i < ex.browser_node_count(); i++)
    texts.push(cstr(ex.browser_node_text(i)));
  assert.ok(texts.includes("Hello Paw"), texts.join("|"));
  assert.ok(!texts.join(" ").includes("alert"));
  assert.ok(!texts.join(" ").includes("color"));
  assert.ok(!texts.join(" ").includes("hidden"));
  assert.ok(texts.some((t) => t.includes("First <para>")));
  assert.ok(texts.includes('two "quoted"'));
  assert.ok(texts.includes("[img: a paw]"));
});
check("links resolve absolute, relative and ..", () => {
  assert.equal(cstr(ex.browser_link_href(0)),
    "https://example.com/abs");
  assert.equal(cstr(ex.browser_link_href(1)),
    "https://example.com/dir/rel/page.html");
  assert.equal(cstr(ex.browser_link_href(2)),
    "https://example.com/up.html");
});
check("layout wraps and lists get bullets", () => {
  const lines = [];
  for (let i = 0; i < ex.browser_line_count(); i++)
    lines.push(cstr(ex.browser_line_text(i)));
  assert.ok(lines.includes("- one"), lines.join("|"));
  assert.ok(lines.every((l) => l.length <= 76));
});

check("clicking a link navigates and asks host to fetch", () => {
  setUrl("paw://home");
  ex.frame(0, 0);
  // find a y that hits a link line by scanning clicks on a copy:
  // home links start after h1+para+h2; scan downwards.
  let hit = 0;
  for (let y = 80; y < 460 && !hit; y += 4) {
    setUrl("paw://home");
    hit = ex.browser_click(60, y);
  }
  assert.equal(hit, 1);
  assert.ok(cstr(ex.browser_url()).startsWith("https://"));
  assert.equal(ex.browser_need_fetch(), 1);
});
check("address bar: focus, type, enter normalizes URL", () => {
  setUrl("paw://home");
  ex.browser_click(200, 20); // focus address bar
  for (let i = 0; i < 20; i++) ex.frame(0, 8); // backspace all
  type("example.org/x");
  ex.frame(0, 13);
  assert.equal(cstr(ex.browser_url()), "https://example.org/x");
  assert.equal(ex.browser_need_fetch(), 1);
});
check("scroll clamps", () => {
  setUrl("paw://home");
  ex.browser_scroll(100000);
  assert.ok(ex.browser_scroll_y() >= 0);
  ex.browser_scroll(-100000);
  assert.equal(ex.browser_scroll_y(), 0);
});
check("oversized page truncates honestly", () => {
  const big = "<p>" + "word ".repeat(4000) + "</p>";
  const bytes = new TextEncoder().encode(big);
  new Uint8Array(memory.buffer).set(
    bytes.subarray(0, ex.browser_input_cap()),
    ex.browser_input_ptr());
  ex.browser_load_buf(bytes.length);
  assert.ok(ex.browser_node_count() > 0);
});

console.log("browser tests: " + passed + "/" + passed);

// --- CSS subset + JS engine + CORS error page (appended checks
// run after the summary line above; count printed separately) ---
let extra = 0;
function check2(name, fn) { fn(); extra++; console.log("ok - " + name); }
check2("CSS tag colors, body background, inline style", () => {
  loadHtml(`<html><head><title>css</title><style>
    body{background:#fff0f6} h1{color:#aa0066} p{color:blue}
    </style></head><body><h1>Head</h1><p>para</p>
    <p style="color:#008800">inline</p></body></html>`);
  assert.equal(ex.browser_page_bg(), 0xfff0f6);
  const colors = [];
  for (let i = 0; i < ex.browser_node_count(); i++)
    colors.push([cstr(ex.browser_node_text(i)), ex.browser_node_color(i)]);
  assert.ok(colors.some(([t, c]) => t === "Head" && c === 0xaa0066), JSON.stringify(colors));
  assert.ok(colors.some(([t, c]) => t === "para" && c === 255));
  assert.ok(colors.some(([t, c]) => t === "inline" && c === 0x008800));
});
check2("JS engine: let, arithmetic, write, title", () => {
  loadHtml(`<html><head><title>before</title></head><body>
    <p>start</p><script>
    let paws = 6 * 7;
    let who = "cwel";
    document.write("counted " + paws + " by " + who);
    console.log("sum " + (paws + 8));
    document.title = "JS OK";
    </script></body></html>`);
  assert.equal(cstr(ex.browser_title()), "JS OK");
  assert.ok(ex.browser_js_count() >= 2);
  const texts = [];
  for (let i = 0; i < ex.browser_node_count(); i++)
    texts.push(cstr(ex.browser_node_text(i)));
  assert.ok(texts.some((t) => t.includes("counted 42 by cwel")), texts.join("|"));
});
check2("CORS error page is honest EN/PL/SZ with demo link", () => {
  ex.browser_status(2);
  assert.equal(ex.browser_status_code(), 2);
  const texts = [];
  for (let i = 0; i < ex.browser_node_count(); i++)
    texts.push(cstr(ex.browser_node_text(i)));
  assert.ok(texts.join(" ").includes("CORS"), texts.join("|"));
  assert.ok(texts.join(" ").includes("SZ:"));
  assert.ok(ex.browser_link_count() >= 2);
});
check2("paw://demo asks host to fetch same-origin demo", () => {
  setUrl("paw://demo/index.html");
  assert.equal(ex.browser_need_fetch(), 1);
  assert.equal(cstr(ex.browser_url()), "paw://demo/index.html");
});
console.log("browser extra tests: " + extra + "/" + extra);

// --- JS engine (lexer/parser/interpreter in PawLang, js.paw) ---
function jsRun(src) {
  const bytes = new TextEncoder().encode(src + "\0");
  const ptr = ex.browser_input_ptr() + ex.browser_input_cap();
  new Uint8Array(memory.buffer).set(bytes, ptr);
  return cstr(ex.browser_js_run(ptr));
}
check2("JS functions, recursion, hoisting", () => {
  ex.browser_js_reset();
  assert.equal(jsRun("fib(15); function fib(n) {" +
    " if (n < 2) { return n; }" +
    " return fib(n - 1) + fib(n - 2); }"), "i:610");
  assert.equal(jsRun("let f = function(x) { return x * 3; }; f(14);"),
    "i:42");
});
check2("JS loops, break/continue, compound assign", () => {
  ex.browser_js_reset();
  assert.equal(jsRun("let s = 0;" +
    " for (let i = 1; i <= 10; i++) { if (i == 4) { continue; }" +
    " if (i == 9) { break; } s += i; } s;"), "i:32");
  assert.equal(jsRun("let n = 0; while (n < 5) { n++; } n * 2;"),
    "i:10");
});
check2("JS strings, comparisons, ternary, typeof", () => {
  ex.browser_js_reset();
  assert.equal(jsRun('"paw" + 3 + "s";'), "s:paw3s");
  assert.equal(jsRun('"abc".length + "ABC".toLowerCase().length;'),
    "i:6");
  assert.equal(jsRun('let w = "cwel"; w.toUpperCase();'), "s:CWEL");
  assert.equal(jsRun('w.includes("we") ? "yes" : "no";'), "s:yes");
  assert.equal(jsRun("typeof w;"), "s:string");
  assert.equal(jsRun('1 == "1";'), "b:1");
  assert.equal(jsRun('1 === "1";'), "b:0");
  assert.equal(jsRun("Math.max(3, 9, 4) + Math.pow(2, 5);"), "i:41");
});
check2("JS errors are reported, step cap stops runaway", () => {
  ex.browser_js_reset();
  jsRun("nosuchvar + 1;");
  assert.ok(cstr(ex.browser_js_error()).includes("ReferenceError"));
  ex.browser_js_reset();
  jsRun("while (true) { }");
  assert.ok(cstr(ex.browser_js_error()).includes("step limit"));
});
check2("JS in page: raw-text < in for, console, write", () => {
  loadHtml(`<html><head><title>js2</title></head><body>
    <p>before</p><script>
    let total = 0;
    for (let i = 0; i < 5; i++) { total += i; }
    console.log("total=" + total);
    document.write("wrote " + total);
    </script></body></html>`);
  const texts = [];
  for (let i = 0; i < ex.browser_node_count(); i++)
    texts.push(cstr(ex.browser_node_text(i)));
  assert.ok(texts.some((t) => t.includes("total=10")), texts.join("|"));
  assert.ok(texts.some((t) => t.includes("wrote 10")), texts.join("|"));
  assert.equal(cstr(ex.browser_js_error()), "");
});
check2("CSS class/id/align/font-size/display/bold", () => {
  loadHtml(`<html><head><title>css2</title><style>
    .hot { color: red; text-align: center; font-weight: bold; }
    #big { font-size: 30px; background-color: #ffee00; }
    .gone { display: none; }
    p, li { color: #123456; }
    </style></head><body>
    <p class="hot">hot para</p>
    <p id="big">big para</p>
    <p class="gone">hidden para</p>
    <p>plain para</p></body></html>`);
  assert.ok(ex.browser_css_rules() >= 6);
  const rows = [];
  for (let i = 0; i < ex.browser_node_count(); i++)
    rows.push([cstr(ex.browser_node_text(i)), i]);
  const at = (t) => rows.find(([x]) => x === t)[1];
  assert.equal(ex.browser_node_color(at("hot para")), 0xff0000);
  assert.equal(ex.browser_node_align(at("hot para")), 1);
  assert.equal(ex.browser_node_bold(at("hot para")), 1);
  assert.equal(ex.browser_node_scale(at("big para")), 4);
  assert.equal(ex.browser_node_bg(at("big para")), 0xffee00);
  assert.equal(ex.browser_node_hidden(at("hidden para")), 1);
  assert.equal(ex.browser_node_color(at("plain para")), 0x123456);
  const lines = [];
  for (let i = 0; i < ex.browser_line_count(); i++)
    lines.push(cstr(ex.browser_line_text(i)));
  assert.ok(!lines.join(" ").includes("hidden para"), lines.join("|"));
});
console.log("browser engine tests done, extra total: " + extra);
check2("google.com fetch then PawSearch fallback status5", () => {
  setUrl("https://www.google.com/search?q=pawverse");
  assert.equal(ex.browser_need_fetch(), 1);
  ex.browser_status(5);
  assert.equal(ex.browser_status_code(), 5);
  assert.equal(ex.browser_need_fetch(), 0);
  const texts=[]; for(let i=0;i<ex.browser_node_count();i++) texts.push(cstr(ex.browser_node_text(i)));
  assert.ok(texts.join(" ").includes("Google"), texts.join("|"));
  assert.ok(texts.join(" ").includes("Pawverse metaverse"), texts.join("|"));
  assert.ok(texts.join(" ").includes("PawSearch"), texts.join("|"));
});
check2("paw://search renders immediately, query decoded+escaped", () => {
  setUrl("paw://search?q=paw%20lang%3Cscript%3E");
  assert.equal(ex.browser_need_fetch(), 0);
  const texts=[]; for(let i=0;i<ex.browser_node_count();i++) texts.push(cstr(ex.browser_node_text(i)));
  assert.ok(texts.join(" ").includes("paw lang<script>"), texts.join("|")); // escaped in HTML, decoded as text, never a tag
});
check2("CSS descendant/child/compound/specificity/multi-class", () => {
  loadHtml(`<html><head><title>css3</title><style>
    div p { color: #111111; }
    div > p { color: #222222; }
    section p { color: #333333; }
    p.hot.big { color: #444444; }
    .hot { color: #555555; }
    #x { color: #666666; }
    * { font-weight: bold; }
    a:hover { color: #777777; }
    p[title] { color: #888888; }
    </style></head><body>
    <div><p>direct</p><span><p>nested</p></span></div>
    <p>outside</p>
    <p class="hot big">compound</p>
    <p class="hot" id="x">idwins</p>
    <p><a href="/y">hoverlink</a></p>
    </body></html>`);
  const rows = [];
  for (let i = 0; i < ex.browser_node_count(); i++)
    rows.push([cstr(ex.browser_node_text(i)), i]);
  const at = (t) => rows.find(([x]) => x === t)[1];
  assert.equal(ex.browser_node_color(at("direct")), 0x222222);
  assert.equal(ex.browser_node_color(at("nested")), 0x111111);
  assert.equal(ex.browser_node_color(at("outside")), -1);
  assert.equal(ex.browser_node_color(at("compound")), 0x444444);
  assert.equal(ex.browser_node_color(at("idwins")), 0x666666);
  assert.equal(ex.browser_node_color(at("hoverlink")), 0x777777);
  assert.equal(ex.browser_node_bold(at("direct")), 1);
});
check2("JS arrays heap aliasing methods split for-of", () => {
  ex.browser_js_reset();
  assert.equal(jsRun("let a=[3,1,2]; a.push(4); a.length;"), "i:4");
  assert.equal(jsRun("let b=a; b[0]=9; a[0];"), "i:9");
  assert.equal(jsRun("a[1]+=10; a.join('-');"), "s:9-11-2-4");
  assert.equal(jsRun("a.pop() + a.indexOf(2) + (a.includes(11)?100:0);"), "i:106");
  assert.equal(jsRun("let s=0; for (let v of a) { s+=v; } s;"), "i:22");
  assert.equal(jsRun("'paw,lang,os'.split(',')[1];"), "s:lang");
  assert.equal(jsRun("a.slice(1).concat([7]).join(',');"), "s:11,2,7");
  assert.equal(jsRun("Array.isArray(a) && typeof a === 'object';"), "b:1");
  assert.equal(jsRun("'' + [1,null,undefined,2];"), "s:1,,,2");
  assert.equal(cstr(ex.browser_js_error()), "");
});
check2("JS objects JSON keys for-in arrow template", () => {
  ex.browser_js_reset();
  assert.equal(jsRun("let o={name:'cwel',paws:4}; o.paws+=1; o.name+o.paws;"), "s:cwel5");
  assert.equal(jsRun("o['extra']=[1,2]; o.extra[1];"), "i:2");
  assert.equal(jsRun("Object.keys(o).join(',');"), "s:name,paws,extra");
  assert.equal(jsRun("JSON.stringify(o);"), 's:{"name":"cwel","paws":5,"extra":[1,2]}');
  assert.equal(jsRun("let ks=''; for (let k in o) { ks+=k+';'; } ks;"), "s:name;paws;extra;");
  assert.equal(jsRun("let inc=x=>x+1; let add=(x,y)=>{return x+y;}; add(inc(40),1);"), "i:42");
  assert.equal(jsRun("let who='paw'; `hi ${who} ${1+2}`;"), "s:hi paw 3");
  assert.equal(jsRun("o.missing;"), "u:");
  assert.equal(cstr(ex.browser_js_error()), "");
});
console.log("browser zerg tests done, extra total: " + extra);
check2("CSS attribute selectors all ops flag specificity", () => {
  loadHtml(`<html><head><title>cssattr</title><style>
    [title] { color: #101010; }
    p[data-kind="Paw"] { color: #202020; }
    p[data-kind="paw" i] { background-color: #303030; }
    [data-tags~="big"] { color: #404040; }
    [lang|="pl"] { color: #505050; }
    a[href^="https://"] { color: #606060; }
    a[href$=".pdf"] { color: #707070; }
    [data-note*="mid dle"] { color: #808080; }
    [hidden] { display: none; }
    p.hot[data-kind] { font-weight: bold; }
    div [data-kind] { text-align: right; }
    .spec { color: #909090; }
    [data-spec] { color: #a0a0a0; }
    p[data-empty^=""] { color: #b0b0b0; }
    img[alt="a paw"] { color: #c0c0c0; }
    [data-x!="y"] { color: #d0d0d0; }
    </style></head><body>
    <p title="hi">presence</p>
    <p data-kind="Paw">exact</p>
    <p data-tags="small big soft">wordlist</p>
    <p lang="pl-PL">dashlang</p>
    <p data-note="a mid dle z">substring</p>
    <p hidden>boolhidden</p>
    <div><p class="hot" data-kind="x">compoundattr</p></div>
    <p class="spec" data-spec="1">specattr</p>
    <p data-empty="v">emptyop</p>
    <p><a href="https://example.com/f.pdf">pdflink</a></p>
    <img alt="a paw">
    <p data-x="z">badop</p>
    </body></html>`);
  const rows = [];
  for (let i = 0; i < ex.browser_node_count(); i++)
    rows.push([cstr(ex.browser_node_text(i)), i]);
  const at = (t) => rows.find(([x]) => x === t)[1];
  assert.equal(ex.browser_node_color(at("presence")), 0x101010);
  assert.equal(ex.browser_node_color(at("exact")), 0x202020);
  assert.equal(ex.browser_node_bg(at("exact")), 0x303030);
  assert.equal(ex.browser_node_color(at("wordlist")), 0x404040);
  assert.equal(ex.browser_node_color(at("dashlang")), 0x505050);
  assert.equal(ex.browser_node_color(at("substring")), 0x808080);
  assert.equal(ex.browser_node_hidden(at("boolhidden")), 1);
  assert.equal(ex.browser_node_bold(at("compoundattr")), 1);
  assert.equal(ex.browser_node_align(at("compoundattr")), 2);
  // attr and class both specificity 10: later rule wins
  assert.equal(ex.browser_node_color(at("specattr")), 0xa0a0a0);
  // empty ^= value never matches (CSS spec)
  assert.equal(ex.browser_node_color(at("emptyop")), -1);
  // href^= and href$= both match, later wins
  assert.equal(ex.browser_node_color(at("pdflink")), 0x707070);
  assert.equal(ex.browser_node_color(at("[img: a paw]")), 0xc0c0c0);
  // unsupported != operator: rule skipped, never faked
  assert.equal(ex.browser_node_color(at("badop")), -1);
});
console.log("browser attr tests done, extra total: " + extra);
check2("CSS structural pseudo nth/not/root/link/of-type", () => {
  loadHtml(`<html><head><title>csspseudo</title><style>
    li:not(.zz) { color: #121212; }
    li:first-child { color: #110000; }
    li:last-child { color: #220000; }
    li:nth-child(0n+3) { color: #330000; }
    li:nth-child(odd) { background-color: #010101; }
    li:nth-child(even) { background-color: #020202; }
    li:nth-last-child(2) { font-weight: bold; }
    li:nth-child(1), li:nth-child(5) { text-align: center; }
    li:nth-child(banana) { color: #cc0000; }
    li:nth-child(2 of li) { background-color: #050505; }
    p:first-of-type { color: #440000; }
    p:last-of-type { color: #550000; }
    p:nth-of-type(2) { color: #660000; }
    p:first-child { color: #141414; }
    .spec { color: #111111; }
    .spec2 { color: #131313; }
    p:only-of-type { color: #770000; }
    span:only-child { color: #880000; }
    p:not(.hot) { text-align: right; }
    p:not(#nope) { background-color: #030303; }
    a:link { color: #990000; }
    a:not([href]) { color: #aa0000; }
    html:root p.rooty { color: #151515; }
    body:root p.rooty2 { color: #161616; }
    p:empty { color: #bb0000; }
    p:has(b) { background-color: #040404; }
    div > :nth-child(-n+2) { font-weight: bold; }
    </style></head><body>
    <ul><li>one</li><li>two</li><li>three</li><li>four</li>
    <li>five</li></ul>
    <div><span>mid</span><p>para1</p><p class="hot">para2</p>
    <span>tail</span><p>para3</p></div>
    <div><p>lonely</p></div>
    <div><span>onlyspan</span></div>
    <div><p class="spec">specfirst</p><p>specsecond</p></div>
    <ul><li>specmate</li><li class="spec2">specnot</li><li>specend</li></ul>
    <div><a href="/x">linkyes</a> <a>linkno</a></div>
    <div><p class="rooty">rooty</p><p class="rooty2">rooty2</p>
    <p class="eh">emptyhas</p></div>
    </body></html>`);
  const rows = [];
  for (let i = 0; i < ex.browser_node_count(); i++)
    rows.push([cstr(ex.browser_node_text(i)), i]);
  const at = (t) => rows.find(([x]) => x === t)[1];
  const col = (t) => ex.browser_node_color(at(t));
  assert.equal(col("one"), 0x110000);
  assert.equal(ex.browser_node_bg(at("one")), 0x010101);
  assert.equal(ex.browser_node_align(at("one")), 1);
  assert.equal(col("two"), 0x121212);
  assert.equal(ex.browser_node_bg(at("two")), 0x020202);
  assert.equal(col("three"), 0x330000);
  assert.equal(ex.browser_node_bold(at("four")), 1);
  assert.equal(col("five"), 0x220000);
  assert.equal(ex.browser_node_align(at("five")), 1);
  assert.equal(col("para1"), 0x440000);
  assert.equal(col("para2"), 0x660000);
  assert.equal(col("para3"), 0x550000);
  assert.equal(ex.browser_node_align(at("para1")), 2);
  assert.equal(ex.browser_node_align(at("para2")), 0);
  assert.equal(ex.browser_node_bg(at("para2")), 0x030303);
  assert.equal(col("lonely"), 0x770000);
  assert.equal(col("onlyspan"), 0x880000);
  assert.equal(col("mid"), -1);
  assert.equal(ex.browser_node_bold(at("mid")), 1);
  assert.equal(ex.browser_node_bold(at("tail")), 0);
  // pseudo=10: p:first-child (11) beats later .spec (10);
  // :not adds argument: li:not(.zz) (11) beats later .spec2
  assert.equal(col("specfirst"), 0x141414);
  assert.equal(col("specmate"), 0x110000);
  assert.equal(col("specnot"), 0x121212);
  assert.equal(col("specend"), 0x330000); // nth-child(3) after last-child
  assert.equal(col("linkyes"), 0x990000);
  assert.equal(col("linkno"), 0xaa0000);
  assert.equal(col("rooty"), 0x151515);
  assert.equal(col("rooty2"), 0x660000); // body:root never
  // :empty/:has unsupported: rules skipped, never faked
  assert.equal(col("emptyhas"), 0x550000); // last-of-type, not :empty
  assert.equal(ex.browser_node_bg(at("emptyhas")), 0x030303);
  assert.equal(ex.browser_node_bold(at("emptyhas")), 0);
});
console.log("browser pseudo tests done, extra total: " + extra);
check2("URL resolution handles references and dot segments", () => {
  const base = "https://example.com/a/b/page.html?old=1#top";
  setUrl(base);
  const resolve = (href) => {
    const bytes = new TextEncoder().encode(href + "\0");
    const ptr = ex.browser_input_ptr() + ex.browser_input_cap();
    new Uint8Array(memory.buffer).set(bytes, ptr);
    return cstr(ex.browser_resolve(ptr));
  };
  assert.equal(resolve("next.html"), "https://example.com/a/b/next.html");
  assert.equal(resolve("../c/./item/../end?q=2#part"),
    "https://example.com/a/c/end?q=2#part");
  assert.equal(resolve("/root/../index"),
    "https://example.com/index");
  assert.equal(resolve("?new=2"), "https://example.com/a/b/page.html?new=2");
  assert.equal(resolve("#part"), "https://example.com/a/b/page.html?old=1#part");
  assert.equal(resolve("//cdn.example/x"), "https://cdn.example/x");
  assert.equal(resolve("paw://home"), "paw://home");
});
console.log("browser URL tests done, extra total: " + extra);
