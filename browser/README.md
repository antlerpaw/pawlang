# PawBrowser

Live: https://antlerpaw.github.io/pawlang/browser/

A web browser written in PawLang, compiled to WebAssembly by
pawc-wasm (itself written in PawLang). Per the DAO direction
(2026-12-27), new Antler & Paw projects are PawLang-only; other
languages only where a host leaves no choice, kept thin and
honest.

## What is PawLang here

Everything that makes it a browser, in `browser.paw`:

- HTML parser subset: tags, attributes, comments, entities
  (`&amp; &lt; &gt; &quot; &#39; &nbsp;`), script/style skipped
- DOM as parallel arrays (kind, text, href)
- layout: word wrap, headings, lists, rules, image alt text
- links: hit testing, relative / absolute / `../` resolution
- address bar editor, URL normalization, `paw://home` built-in page
- scrolling, scrollbar, status strip, all framebuffer rendering
  with the hand-drawn 3x5 glyphs from `wasm/stdlib.paw`

## What is not PawLang (yet)

- `index.html` thin host glue a browser page cannot avoid:
  fetch bytes into the input buffer, blit `fb_pixel` to canvas,
  forward keys/taps/wheel. No parsing, layout or navigation.
- Fetch/TLS/CORS are the host's, like every wasm program.
- No JavaScript engine in PawLang yet (next stage), no CSS yet,
  ASCII font only (UTF-8 shows `?`), pages capped at 12 KB input,
  heap is a bump allocator (long sessions leak by design).

## Build and test

```sh
./browser/build.sh        # browser.paw -> browser.wasm
node tests/browser_test.mjs
```

PL: przegladarka w PawLang - parser HTML, DOM, uklad, linki i
pasek adresu w PawLang na wasm; host tylko pobiera bajty i rysuje
piksele. Brak silnika JS i CSS, CORS moze blokowac strony.

SZ: c!PawBrowser PL parser/DOM/layout/link;host=fetch+fb;JS=-;CSS=-
