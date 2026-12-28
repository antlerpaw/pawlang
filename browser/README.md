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
- CSS subset (`css.paw`): tag/class/id/universal and compound
  `tag.class#id` selectors, descendant and child (`>`)
  combinators, comma lists, attribute selectors
  `[a] [a=v] [a~=v] [a|=v] [a^=v] [a$=v] [a*=v]` with
  optional `i`/`s` flag, structural pseudo classes
  `:first-child` `:last-child` `:only-child`
  `:nth-child(an+b)` `:nth-last-child` `:first-of-type`
  `:last-of-type` `:only-of-type` `:nth-of-type`
  `:nth-last-of-type` `:not(compound)` `:root` `:link`
  (sibling position from an element registry; dynamic
  `:hover` stripped, `:empty`/`:has`/`:is`/`:where` rules
  skipped), real specificity (id 100, class/attr/pseudo
  10, tag 1, `:not` adds its argument) then source order,
  multi-class elements, `color`, `background(-color)`,
  `font-size`, `text-align`, `font-weight`, `display: none`,
  inline styles, body background. Sibling selectors
  are skipped, never faked
- JavaScript engine (`js.paw`): lexer, recursive-descent
  parser and tree-walking interpreter in PawLang - functions
  and recursion, arrow functions, template literals `${}`,
  let/var/const, if/while/for/for-of/for-in, break/continue,
  arrays and plain objects on an own heap (literals,
  index/member get and set, real aliasing, length,
  push/pop/join/indexOf/includes/slice/concat/reverse,
  Object.keys/values, Array.isArray, JSON.stringify, string
  split), operators with JS-ish coercion, string methods,
  Math, `console.log`, `alert`, `document.write`,
  `document.title`; step and call-depth caps, errors shown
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
- JS has no floats/DOM API/closures over locals yet, CSS
  has no sibling selectors or box layout yet,
  ASCII font only (UTF-8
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

SZ: c!PawBrowser PL CSS desc/child/compound/attr/pseudo-nth-not/spec JS arr/obj/arrow/tmpl;CORS ER;demo OK

Google goal: type `google.com` or `google.com/search?q=pawverse`. Host tries direct fetch, then own PawSnap Hub proxy (`localStorage.paw_hub`, see PROXY.md), then PawLang renders PawSearch fallback (google-like, own index, honest label). `paw://search?q=...` renders it immediately.
