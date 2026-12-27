# PawBrowser fetch and CORS - honest design

PawBrowser is an original PawLang engine (HTML parser, DOM, CSS
subset, JS engine slice, layout, links), compiled to wasm. It is
not a wrapper around Chromium or any existing engine. The thin
host page only fetches bytes, blits pixels and forwards input,
which a wasm program in a browser page cannot avoid.

## Why CORS errors happen

When PawBrowser runs as a web page, the host browser enforces
CORS: cross-origin pages are readable only if they send
`Access-Control-Allow-Origin`. Same-origin pages (the bundled
`demo/`, antlerpaw.github.io) always work. Blocked fetches show
an honest error page in EN/PL/SZ with demo/home links. We do
not use public CORS proxies (abuse, privacy, reliability).

## Own proxy spec (future, PawSnap Hub VPS)

When the DAO hub server exists (VPS decision postponed by Jan),
it may offer `GET /api/v1/fetch?url=...` with:

- allowlist of schemes http/https only, no credentials in URL
- SSRF guard: resolve DNS, block private/loopback/link-local
  ranges, re-check after redirects, max 3 redirects
- size cap (256 KB), timeout 5 s, content-type text/html only
- rate limit per PawSnap account token, no anonymous open proxy
- response returned with our own CORS header, cache 60 s
- logs: host only, no paths or query strings

Until then: same-origin first, CORS-enabled sites second,
honest error otherwise. A native PawLang build (PawOS) will do
its own sockets/TLS in PawLang and will not have CORS at all;
that is the road to beating Chromium for our use, not a wrapper.

PL: blad CORS jest uczciwie pokazywany, demo z tego samego
origin dziala zawsze, publiczne proxy nie bedzie uzywane.
SZ: c!PawBrowser CORS ER honest;demo same-origin;proxy own spec
