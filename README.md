# imejis for Node.js and TypeScript

The official [imejis](https://imejis.io) SDK. Turn a design into an image with
your own text, images and data: get the bytes, a public URL, an expiring
signed URL, or every size of the design at once.

- Typed, ESM and CommonJS, no runtime dependencies
- Node 18+, Bun, Deno and edge runtimes (anything with `fetch`)
- Retries, timeouts and typed errors built in

```bash
npm install imejis
```

## Quick start

Create a render key under **Settings > API keys** in imejis, and copy a
design's render code from its API panel (it looks like `etpd-V1CzPXpw`).

```ts
import { writeFile } from 'node:fs/promises';
import { Imejis } from 'imejis';

const imejis = new Imejis({ apiKey: process.env.IMEJIS_API_KEY });

const image = await imejis.render('etpd-V1CzPXpw', {
  'title.text': 'Summer sale',
  'photo.image': 'https://example.com/shoes.jpg',
});
await writeFile('sale.png', image.data);
```

`new Imejis()` with no arguments reads `IMEJIS_API_KEY` (or
`IMEJIS_ACCESS_TOKEN`) from the environment.

## Authentication

| Credential        | Option        | What it can do                                                           |
| ----------------- | ------------- | ------------------------------------------------------------------------ |
| Render key        | `apiKey`      | Render any design in its workspace                                       |
| OAuth access token | `accessToken` | Everything: list and search designs, read fields and sizes, and render |

With an access token the SDK finds one of the account's render keys (or
creates one named `imejis SDK`) the first time it renders, and reuses it. Use
an access token when you act for an imejis user, for example in an app or an
AI agent that signed them in with OAuth; see
[api.imejis.io/auth.md](https://api.imejis.io/auth.md).

## Render

Overrides are keyed `layer.property`, the dot paths `designs.fields()`
returns. Nested objects work too: `{ title: { text: 'Hi', color: '#fff' } }`.
Anything you leave out keeps the design's value.

```ts
// Bytes (nothing stored)
const image = await imejis.render('etpd-V1CzPXpw', { 'title.text': 'Hi' }, {
  format: 'jpeg', // png (default), jpeg, webp or pdf
  quality: 85, // 1-100, for jpeg
  size: 'story', // one of the design's sizes; omit for the main size
});
image.data; // Uint8Array
image.contentType; // 'image/jpeg'
image.warnings; // e.g. an override key that matched no layer

// A public, permanent URL hosted by imejis
const { url } = await imejis.renderToUrl('etpd-V1CzPXpw', { 'title.text': 'Hi' });

// A private URL that expires (minutes, 1 to 10080; default 60)
const signed = await imejis.renderSignedUrl('etpd-V1CzPXpw', {}, { expiresIn: 30 });
signed.url;
signed.expiresAt;
```

With an access token you can pass the design id from `designs.list()`
instead of the render code; the SDK looks the code up once and caches it.

### Every size at once

```ts
const result = await imejis.renderAllSizes('etpd-V1CzPXpw', { 'title.text': 'Hi' });
for (const r of result.results) {
  console.log(r.size, r.ok ? r.url : r.error);
}
```

Without `sizes`, it renders the main size plus every other size of the
design. Name them to pick some: `{ sizes: ['master', 'story'] }`. Pass
`delivery: 'signed'` (and `expiresIn`) for expiring URLs.

### Bulk

Up to 25 renders of any designs, sizes and values in one call, returned in
input order. A failed item does not stop the others.

```ts
const batch = await imejis.renderBulk(
  [
    { design: 'etpd-V1CzPXpw', overrides: { 'title.text': 'Alice' } },
    { design: 'etpd-V1CzPXpw', overrides: { 'title.text': 'Bob' }, size: 'story' },
  ],
  { format: 'webp' },
);
console.log(batch.succeeded, batch.failed);
```

## Designs

These need an access token.

```ts
const page = await imejis.designs.list({ page: 1, limit: 50 }); // newest first
for await (const design of imejis.designs.iterate()) console.log(design.name);

const matches = await imejis.designs.search('summer sale'); // exact names first

const config = await imejis.designs.config(page.designs[0].id);
config.renderCode; // 'etpd-V1CzPXpw'
config.fields; // [{ key: 'title.text', kind: 'text', defaultValue: 'Hello', ... }]
config.sizes; // [{ id: 'master', name: 'Master', width: 1200, height: 630 }, ...]
```

## Errors

Every failure is an `ImejisError` with `status`, `body` and `requestId`.
Catch the common cases by type:

```ts
import { AuthenticationError, NotFoundError, RateLimitError } from 'imejis';

try {
  await imejis.render('etpd-V1CzPXpw');
} catch (err) {
  if (err instanceof RateLimitError) {
    // the workspace's render quota is used up
  } else if (err instanceof NotFoundError) {
    // wrong render code, or a design in another workspace
  } else if (err instanceof AuthenticationError) {
    // bad or expired key / token
  } else throw err;
}
```

| Class                   | When                                                    |
| ----------------------- | ------------------------------------------------------- |
| `BadRequestError`       | 400                                                     |
| `AuthenticationError`   | 401                                                     |
| `PermissionDeniedError` | 403                                                     |
| `NotFoundError`         | 404                                                     |
| `GoneError`             | 410, a design from the retired editor                   |
| `RateLimitError`        | 429, render quota used up                               |
| `InternalServerError`   | 5xx                                                     |
| `ConnectionError`       | no response; `TimeoutError` when `timeout` passed       |
| `ImejisConfigError`     | the SDK was called wrongly (checked before any request) |

## Options

```ts
new Imejis({
  apiKey: '...',
  accessToken: '...',
  timeout: 60_000, // ms per request
  maxRetries: 2, // network errors, 5xx, and 429 with Retry-After
  renderKeyName: 'imejis SDK', // the key an access token reuses or creates
  fetch: customFetch, // proxies, tests
});
```

A 429 for a spent render quota is not retried, since waiting a few seconds
cannot help. Each render (and each item of a bulk call) uses one render from
the workspace's quota; failed renders are refunded.

## License

MIT
