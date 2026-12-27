# PawBrowser

Live: https://antlerpaw.github.io/pawlang/browser/

A web browser written in PawLang, compiled to WebAssembly by
pawc-wasm (itself written in PawLang). Per the DAO direction
(2026-12-27), new Antler & Paw projects are PawLang-only; other
languages only where a host leaves no choice, kept thin and
honest.

## What is PawLang here

Everything that makes it a browser, in PawLang:

- HTML parser subset (`browser.paw`): tags, attributes,
  comments, entities (`&amp; &lt; &gt; &quot; &#39; &nbsp;`),
  raw-text script/style capture
- DOM as parallel arrays (kind, text, href, CSS results)
- layout: word wrap, headings, lists, rules, image alt text
- links: hit testing, relative / absolute / `../` resolution
- address bar editor, URL normalization, `paw://home` built-in page
- scrolling, scrollbar, status strip, all framebuffer rendering
  with the hand-drawn 3x5 glyphs from `wasm/stdlib.paw`
- CSS subset (`css.paw`): tag/class/id selectors with
  specificity, comma lists, `color`, `background(-color)`,
  `font-size`, `text-align`, `font-weight`, `display: none`,
  inline styles, body background
- JavaScript engine (`js.paw`): lexer, recursive-descent
  parser and tree-walking interpreter in PawLang - functions
  and recursion, let/var/const, if/while/for, break/continue,
  operators with JS-ish coercion, string methods, Math,
  `console.log`, `alert`, `document.write`, `document.title`;
  step and call-depth caps, errors shown on the page
- same-origin demo at `paw://demo/index.html` (`demo/`),
  honest CORS/HTTP error page EN/PL/SZ, own-proxy spec in
  `PROXY.md` (no public proxy abuse)

## What is not PawLang (yet)

- `index.html` thin host glue a browser page cannot avoid:
  fetch bytes into the input buffer, blit `fb_pixel` to canvas,
  forward keys/taps/wheel. No parsing, layout or navigation.
- Fetch/TLS/CORS are the host's, like every wasm program;
  cross-origin pages without CORS headers cannot be read from
  a web page - that is the host browser's rule, shown honestly.
- JS has no objects/arrays/floats/DOM API yet (integers,
  strings, booleans, functions), CSS has no combinators,
  pseudo classes or box layout yet, ASCII font only (UTF-8
  shows `?`), pages capped at 12 KB input, heap is a bump
  allocator (long sessions leak by design). Native PawOS
  build with own PawLang sockets/TLS is the road past CORS
  and Chromium.

## Build and test

```sh
./browser/build.sh        # browser.paw -> browser.wasm
node tests/browser_test.mjs
```

PL: przegladarka w PawLang - parser HTML, DOM, CSS, silnik JS,
uklad, linki i pasek adresu w PawLang na wasm; host tylko
pobiera bajty i rysuje piksele. CORS blokuje obce strony bez
naglowkow, demo z tego samego origin dziala zawsze.

SZ: c!PawBrowser PL parser/DOM/CSS/JS;CORS ER honest;demo OK

Google goal: type `google.com` or `google.com/search?q=pawverse`. Host tries direct fetch, then own PawSnap Hub proxy (`localStorage.paw_hub`, see PROXY.md), then PawLang renders PawSearch fallback (google-like, own index, honest label). `paw://search?q=...` renders it immediately.
