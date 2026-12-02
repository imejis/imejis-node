import { describe, expect, it, vi } from 'vitest';
import type * as core from '../src/core';
import {
  AuthenticationError,
  Imejis,
  ImejisConfigError,
  ImejisError,
  NotFoundError,
  RateLimitError,
  TimeoutError,
  type DesignPage,
  type DesignSummary,
  type FieldSpec,
  type SizeVariation,
} from '../src';

interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
}

type Handler = (call: Call) => Response | Promise<Response>;

const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

/** A fetch that answers from `routes` (first match by `METHOD path`) and records calls. */
function mockFetch(routes: Record<string, Handler | Handler[]>) {
  const calls: Call[] = [];
  const counters: Record<string, number> = {};
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const call: Call = {
      method: init?.method ?? 'GET',
      url,
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const key = `${call.method} ${url.host}${url.pathname}`;
    const route = routes[key];
    if (!route) throw new Error(`unexpected ${key}`);
    const n = (counters[key] = (counters[key] ?? 0) + 1);
    const handler = Array.isArray(route)
      ? route[Math.min(n, route.length) - 1]!
      : route;
    return handler(call);
  });
  return { fetch, calls };
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

const CONFIG = {
  render: 'https://render.imejis.io/v1/etpd-V1CzPXpw',
  data: {
    pure: {
      headline: { text: 'Hello', color: '#000000' },
      logo: { image: 'https://example.com/logo.png' },
    },
  },
  variations: [
    { id: 'master', name: 'Master', dimensions: { width: 1200, height: 630 } },
    { id: 'story', name: 'Story', dimensions: { width: 1080, height: 1920 } },
  ],
};

const DESIGN_ID = '6650f1c2a1b2c3d4e5f60718';

describe('construction', () => {
  it('needs an api key or access token', () => {
    const saved = { ...process.env };
    delete process.env.IMEJIS_API_KEY;
    delete process.env.IMEJIS_ACCESS_TOKEN;
    try {
      expect(() => new Imejis()).toThrow(ImejisConfigError);
    } finally {
      process.env = saved;
    }
  });

  it('reads IMEJIS_API_KEY from the environment', async () => {
    process.env.IMEJIS_API_KEY = 'env-key';
    try {
      const { fetch, calls } = mockFetch({
        'POST render.imejis.io/v1/abc': () =>
          new Response(PNG, { headers: { 'content-type': 'image/png' } }),
      });
      await new Imejis({ fetch }).render('abc');
      expect(calls[0]!.headers['dma-api-key']).toBe('env-key');
    } finally {
      delete process.env.IMEJIS_API_KEY;
    }
  });
});

describe('render', () => {
  it('posts overrides to the render host with the key and returns bytes', async () => {
    const { fetch, calls } = mockFetch({
      'POST render.imejis.io/v1/etpd-V1CzPXpw': () =>
        new Response(PNG, {
          headers: {
            'content-type': 'image/jpeg',
            'x-dma-warnings': encodeURIComponent(
              JSON.stringify(['"nope" matched no layer']),
            ),
          },
        }),
    });
    const imejis = new Imejis({ apiKey: 'k1', fetch });
    const image = await imejis.render(
      'etpd-V1CzPXpw',
      { 'headline.text': 'Hi', logo: { image: 'https://x/y.png' } },
      { format: 'jpeg', quality: 80, size: 'story' },
    );
    expect(image.data).toEqual(PNG);
    expect(image.contentType).toBe('image/jpeg');
    expect(image.format).toBe('jpeg');
    expect(image.warnings).toEqual(['"nope" matched no layer']);
    const [call] = calls;
    expect(call!.headers['dma-api-key']).toBe('k1');
    expect(call!.headers.authorization).toBeUndefined();
    expect(Object.fromEntries(call!.url.searchParams)).toEqual({
      delivery: 'stream',
      format: 'jpeg',
      quality: '80',
      variation: 'story',
    });
    expect(call!.body).toEqual({
      'headline.text': 'Hi',
      logo: { image: 'https://x/y.png' },
    });
  });

  it('refuses render options inside overrides', async () => {
    const { fetch } = mockFetch({});
    const imejis = new Imejis({ apiKey: 'k', fetch });
    await expect(imejis.render('abc', { format: 'jpeg' })).rejects.toThrow(
      /render option/,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('validates format, quality and expiresIn before calling', async () => {
    const { fetch } = mockFetch({});
    const imejis = new Imejis({ apiKey: 'k', fetch });
    await expect(
      imejis.render('a', {}, { format: 'gif' as never }),
    ).rejects.toThrow(/format/);
    await expect(imejis.render('a', {}, { quality: 101 })).rejects.toThrow(
      /quality/,
    );
    await expect(
      imejis.renderSignedUrl('a', {}, { expiresIn: 0 }),
    ).rejects.toThrow(/expiresIn/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns a hosted URL', async () => {
    const { fetch, calls } = mockFetch({
      'POST render.imejis.io/v1/abc': () =>
        json({
          success: true,
          url: 'https://cdn/x.png',
          delivery: 'hosted',
          format: 'png',
          file: { size: 1234 },
        }),
    });
    const stored = await new Imejis({ apiKey: 'k', fetch }).renderToUrl('abc', {
      'a.text': 'b',
    });
    expect(stored).toEqual({
      url: 'https://cdn/x.png',
      format: 'png',
      size: 1234,
      expiresAt: undefined,
      warnings: [],
    });
    expect(calls[0]!.url.searchParams.get('delivery')).toBe('hosted');
    expect(calls[0]!.url.searchParams.has('expiresIn')).toBe(false);
  });

  it('returns a signed URL with its expiry', async () => {
    const { fetch, calls } = mockFetch({
      'POST render.imejis.io/v1/abc': () =>
        json({
          success: true,
          url: 'https://signed/x',
          expiresAt: '2026-12-02T14:00:00Z',
          format: 'webp',
        }),
    });
    const stored = await new Imejis({ apiKey: 'k', fetch }).renderSignedUrl(
      'abc',
      {},
      { expiresIn: 30, format: 'webp' },
    );
    expect(stored.url).toBe('https://signed/x');
    expect(stored.expiresAt).toBe('2026-12-02T14:00:00Z');
    expect(calls[0]!.url.searchParams.get('delivery')).toBe('signed');
    expect(calls[0]!.url.searchParams.get('expiresIn')).toBe('30');
  });
});

describe('OAuth access token', () => {
  it('fetches a render key once and resolves a design id to its render code', async () => {
    const { fetch, calls } = mockFetch({
      'GET api.imejis.io/settings/api-keys': () =>
        json({
          docs: [
            { name: 'Other', key: 'old', active: false },
            { name: 'Zapier', key: 'zk', active: true },
          ],
        }),
      [`GET api.imejis.io/designs/v2/${DESIGN_ID}/config`]: () => json(CONFIG),
      'POST render.imejis.io/v1/etpd-V1CzPXpw': () =>
        new Response(PNG, { headers: { 'content-type': 'image/png' } }),
    });
    const imejis = new Imejis({ accessToken: 'tok', fetch });
    await imejis.render(DESIGN_ID);
    await imejis.render(DESIGN_ID);
    const paths = calls.map((c) => `${c.method} ${c.url.pathname}`);
    expect(paths).toEqual([
      `GET /designs/v2/${DESIGN_ID}/config`,
      'GET /settings/api-keys',
      'POST /v1/etpd-V1CzPXpw',
      'POST /v1/etpd-V1CzPXpw',
    ]);
    expect(calls[0]!.headers.authorization).toBe('Bearer tok');
    expect(calls[2]!.headers['dma-api-key']).toBe('zk');
  });

  it('creates its own render key when the account has none', async () => {
    const { fetch, calls } = mockFetch({
      'GET api.imejis.io/settings/api-keys': () => json({ docs: [] }),
      'POST api.imejis.io/settings/api-keys/create': () =>
        json({ name: 'imejis SDK', key: 'new-key' }),
      'POST render.imejis.io/v1/abc': () => new Response(PNG),
    });
    await new Imejis({ accessToken: 'tok', fetch }).render('abc');
    expect(calls[1]!.body).toEqual({ name: 'imejis SDK' });
    expect(calls[2]!.headers['dma-api-key']).toBe('new-key');
  });

  it('says an API key cannot list designs', async () => {
    const { fetch } = mockFetch({});
    await expect(
      new Imejis({ apiKey: 'k', fetch }).designs.list(),
    ).rejects.toThrow(/accessToken/);
  });
});

describe('designs', () => {
  const page = (docs: unknown[], pageNo: number, hasNextPage: boolean) =>
    json({ docs, page: pageNo, hasNextPage, totalDocs: 3 });

  it('lists a page', async () => {
    const { fetch, calls } = mockFetch({
      'GET api.imejis.io/designs/v2': () =>
        page(
          [
            {
              _id: DESIGN_ID,
              name: 'OG card',
              designId: 'etpd-V1CzPXpw',
              dimension: { width: 1200, height: 630 },
            },
          ],
          2,
          false,
        ),
    });
    const result = await new Imejis({ accessToken: 't', fetch }).designs.list({
      page: 2,
      limit: 10,
    });
    expect(result.designs[0]).toMatchObject({
      id: DESIGN_ID,
      renderCode: 'etpd-V1CzPXpw',
      width: 1200,
    });
    expect(result.page).toBe(2);
    expect(calls[0]!.url.searchParams.get('$page')).toBe('2');
    expect(calls[0]!.url.searchParams.get('$limit')).toBe('10');
  });

  it('iterates and searches across pages, exact names first', async () => {
    const { fetch } = mockFetch({
      'GET api.imejis.io/designs/v2': [
        () =>
          page(
            [
              { _id: 'a1', name: 'Summer sale banner' },
              { _id: 'a2', name: 'Blog' },
            ],
            1,
            true,
          ),
        () => page([{ _id: 'a3', name: 'summer sale' }], 2, false),
      ],
    });
    const imejis = new Imejis({ accessToken: 't', fetch });
    const found = await imejis.designs.search('Summer Sale');
    expect(found.map((d) => d.id)).toEqual(['a3', 'a1']);
  });

  it('iterates every design', async () => {
    const { fetch } = mockFetch({
      'GET api.imejis.io/designs/v2': [
        () => page([{ _id: 'a1', name: 'A' }], 1, true),
        () => page([{ _id: 'a2', name: 'B' }], 2, false),
      ],
    });
    const ids: string[] = [];
    for await (const d of new Imejis({
      accessToken: 't',
      fetch,
    }).designs.iterate())
      ids.push(d.id);
    expect(ids).toEqual(['a1', 'a2']);
  });

  it('reads fields (text first) and sizes from the config', async () => {
    const { fetch } = mockFetch({
      [`GET api.imejis.io/designs/v2/${DESIGN_ID}/config`]: () => json(CONFIG),
    });
    const config = await new Imejis({ accessToken: 't', fetch }).designs.config(
      DESIGN_ID,
    );
    expect(config.renderCode).toBe('etpd-V1CzPXpw');
    expect(config.fields.map((f) => f.key)).toEqual([
      'headline.text',
      'logo.image',
      'headline.color',
    ]);
    expect(config.sizes.map((s) => s.id)).toEqual(['master', 'story']);
  });
});

describe('renderAllSizes and renderBulk', () => {
  it('renders every size of a design', async () => {
    const { fetch, calls } = mockFetch({
      [`GET api.imejis.io/designs/v2/${DESIGN_ID}/config`]: () => json(CONFIG),
      'GET api.imejis.io/settings/api-keys': () =>
        json({ docs: [{ name: 'imejis SDK', key: 'sk', active: true }] }),
      'POST render.imejis.io/bulk': () =>
        json({
          success: true,
          results: [
            {
              index: 0,
              designId: 'etpd-V1CzPXpw',
              variation: 'master',
              success: true,
              url: 'https://cdn/m.png',
              format: 'png',
            },
            {
              index: 1,
              designId: 'etpd-V1CzPXpw',
              variation: 'story',
              success: false,
              error: 'boom',
            },
          ],
          summary: { total: 2, succeeded: 1, failed: 1 },
        }),
    });
    const result = await new Imejis({ accessToken: 't', fetch }).renderAllSizes(
      DESIGN_ID,
      { 'headline.text': 'Hi' },
    );
    expect(calls.at(-1)!.body).toEqual({
      designId: 'etpd-V1CzPXpw',
      variations: ['master', 'story'],
      overrides: { 'headline.text': 'Hi' },
      delivery: 'hosted',
    });
    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.results[0]).toMatchObject({
      ok: true,
      size: 'master',
      url: 'https://cdn/m.png',
    });
    expect(result.results[1]).toMatchObject({
      ok: false,
      size: 'story',
      error: 'boom',
    });
  });

  it('asks the render host for every size when it only has an API key', async () => {
    const { fetch, calls } = mockFetch({
      'POST render.imejis.io/bulk': () => json({ success: true, results: [] }),
    });
    await new Imejis({ apiKey: 'k', fetch }).renderAllSizes(
      'abc',
      {},
      { delivery: 'signed', expiresIn: 5 },
    );
    expect(calls[0]!.body).toEqual({
      designId: 'abc',
      variations: 'all',
      overrides: {},
      delivery: 'signed',
      expiresIn: 5,
    });
  });

  it('sends a bulk batch with signed delivery', async () => {
    const { fetch, calls } = mockFetch({
      'POST render.imejis.io/bulk': () =>
        json({
          success: true,
          results: [
            {
              index: 0,
              designId: 'a',
              success: true,
              url: 'u',
              expiresAt: 'e',
            },
          ],
        }),
    });
    const res = await new Imejis({ apiKey: 'k', fetch }).renderBulk(
      [
        {
          design: 'a',
          overrides: { 'x.text': '1' },
          size: 'story',
          filename: 'one',
        },
      ],
      { delivery: 'signed', expiresIn: 15, format: 'jpeg' },
    );
    expect(calls[0]!.body).toEqual({
      items: [
        {
          designId: 'a',
          variation: 'story',
          overrides: { 'x.text': '1' },
          filename: 'one',
        },
      ],
      delivery: 'signed',
      format: 'jpeg',
      expiresIn: 15,
    });
    expect(res.results[0]).toMatchObject({
      ok: true,
      url: 'u',
      expiresAt: 'e',
    });
  });

  it('caps a batch at 25', async () => {
    const { fetch } = mockFetch({});
    const items = Array.from({ length: 26 }, () => ({ design: 'a' }));
    await expect(
      new Imejis({ apiKey: 'k', fetch }).renderBulk(items),
    ).rejects.toThrow(/at most 25/);
  });
});

describe('errors and retries', () => {
  const fast = { maxRetries: 2 };

  it('maps 401, 404 and 429 to typed errors', async () => {
    const cases: [number, unknown, new (...a: never[]) => ImejisError][] = [
      [401, { error: true, message: 'Invalid API key' }, AuthenticationError],
      [404, { error: true, message: 'design not found' }, NotFoundError],
      [429, { error: true, message: 'Render quota exceeded' }, RateLimitError],
    ];
    for (const [status, body, type] of cases) {
      const { fetch } = mockFetch({
        'POST render.imejis.io/v1/abc': () =>
          json(body, status, { 'x-request-id': 'r1' }),
      });
      const err = await new Imejis({ apiKey: 'k', fetch, ...fast })
        .render('abc')
        .catch((e) => e);
      expect(err).toBeInstanceOf(type);
      expect(err).toBeInstanceOf(ImejisError);
      expect(err.status).toBe(status);
      expect(err.requestId).toBe('r1');
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it('retries 5xx and network errors, then succeeds', async () => {
    vi.useFakeTimers();
    try {
      const { fetch } = mockFetch({
        'POST render.imejis.io/v1/abc': [
          () => json({ message: 'down' }, 503),
          () => {
            throw new TypeError('fetch failed');
          },
          () => new Response(PNG),
        ],
      });
      const promise = new Imejis({ apiKey: 'k', fetch, ...fast }).render('abc');
      await vi.runAllTimersAsync();
      expect((await promise).data).toEqual(PNG);
      expect(fetch).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries a 429 that says when to come back', async () => {
    vi.useFakeTimers();
    try {
      const { fetch } = mockFetch({
        'POST render.imejis.io/v1/abc': [
          () => json({}, 429, { 'retry-after': '1' }),
          () => new Response(PNG),
        ],
      });
      const promise = new Imejis({ apiKey: 'k', fetch }).render('abc');
      await vi.runAllTimersAsync();
      await promise;
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives up after maxRetries', async () => {
    const { fetch } = mockFetch({
      'POST render.imejis.io/v1/abc': () => json({}, 500),
    });
    const err = await new Imejis({ apiKey: 'k', fetch, maxRetries: 0 })
      .render('abc')
      .catch((e) => e);
    expect(err.status).toBe(500);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('times out', async () => {
    const fetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );
    const err = await new Imejis({
      apiKey: 'k',
      fetch,
      timeout: 10,
      maxRetries: 0,
    })
      .render('abc')
      .catch((e) => e);
    expect(err).toBeInstanceOf(TimeoutError);
  });

  it('treats a 200 with success:false as a failure', async () => {
    const { fetch } = mockFetch({
      'GET api.imejis.io/designs/v2': () =>
        json({ success: false, message: 'Verify your email first' }),
    });
    await expect(
      new Imejis({ accessToken: 't', fetch }).designs.list(),
    ).rejects.toThrow('Verify your email first');
  });
});

// The public types are declared in the SDK so its typings stand alone; keep
// them interchangeable with the shared core's.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const typeChecks: [
  Same<DesignSummary, core.DesignSummary>,
  Same<DesignPage, core.DesignPage>,
  Same<FieldSpec, core.FieldSpec>,
  Same<SizeVariation, core.SizeVariation>,
] = [true, true, true, true];
void typeChecks;

describe('package', () => {
  it('VERSION matches package.json', async () => {
    const { VERSION } = await import('../src');
    const pkg = await import('../package.json');
    expect(VERSION).toBe(pkg.version);
  });
});
