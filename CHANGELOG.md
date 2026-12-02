# Changelog

## 0.1.1

- Released through npm trusted publishing (OIDC) from imejis/imejis-node, with provenance. No API changes.

## 0.1.0

First release.

- `Imejis` client (ESM and CommonJS, typed, no runtime dependencies), with an API key (render key) or an OAuth access token.
- `designs.list()`, `designs.iterate()`, `designs.search()`, `designs.config()`, `designs.fields()`, `designs.sizes()`.
- `render()` (bytes), `renderToUrl()` (public URL), `renderSignedUrl()` (expiring URL).
- `renderAllSizes()` and `renderBulk()` (up to 25 renders a call).
- Typed errors, retries with backoff, timeouts.
