import {
  BULK_MAX_ITEMS,
  DEFAULT_API_BASE_URL,
  DEFAULT_RENDER_BASE_URL,
  EXPIRES_IN_MAX_MINUTES,
  MAX_PAGE_SIZE,
  QUALITY_MAX,
  QUALITY_MIN,
  RENDER_FORMATS,
  RESERVED_RENDER_KEYS,
  apiEndpoints,
  extensionFor,
  mimeTypeFor,
  parseDesignPage,
  parseRenderConfig,
  parseStoredImage,
  renderEndpoints,
  sortFieldsForForm,
  type ApiEndpoints,
  type RenderEndpoints,
} from './core';
import { ImejisConfigError, ImejisError } from './errors';
import {
  send,
  type FetchLike,
  type HttpOptions,
  type HttpRequest,
} from './http';
import type {
  AllSizesOptions,
  BulkItem,
  BulkOptions,
  BulkResponse,
  BulkResult,
  DesignConfig,
  DesignPage,
  DesignSummary,
  FieldSpec,
  ListDesignsOptions,
  Overrides,
  Profile,
  RenderOptions,
  RenderedImage,
  SearchDesignsOptions,
  SignedUrlOptions,
  SizeVariation,
  StoredRender,
} from './types';
import { VERSION } from './version';

export interface ImejisOptions {
  /**
   * A render API key (`dma-api-key`), from imejis Settings > API keys.
   * Renders with it. Defaults to `process.env.IMEJIS_API_KEY`.
   */
  apiKey?: string;
  /**
   * An OAuth access token issued by imejis. Lists designs and reads their
   * fields; renders too, by fetching (or creating) one of the account's render
   * keys. Defaults to `process.env.IMEJIS_ACCESS_TOKEN`.
   */
  accessToken?: string;
  /** Name of the render key the SDK reuses or creates for an access token. */
  renderKeyName?: string;
  /** Default `https://api.imejis.io`. */
  baseUrl?: string;
  /** Default `https://render.imejis.io`. */
  renderBaseUrl?: string;
  /** Per-request timeout in ms. Default 60000. */
  timeout?: number;
  /** Retries for network errors, 5xx and 429 with Retry-After. Default 2. */
  maxRetries?: number;
  /** A custom fetch (proxies, tests). Default `globalThis.fetch`. */
  fetch?: FetchLike;
}

const DEFAULT_RENDER_KEY_NAME = 'imejis SDK';
const MONGO_ID = /^[a-f0-9]{24}$/i;

const env = (name: string): string | undefined => {
  const proc = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  const value = proc?.env?.[name];
  return value ? value : undefined;
};

interface KeyDoc {
  name?: string;
  key?: string;
  active?: boolean;
}

interface RawBulkRow {
  index?: number;
  designId?: string;
  variation?: string;
  filename?: string;
  success?: boolean;
  error?: string;
  warnings?: unknown;
  [key: string]: unknown;
}

function decodeWarnings(header: string | null): string[] {
  if (!header) return [];
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(header));
    return Array.isArray(parsed)
      ? parsed.filter((w): w is string => typeof w === 'string')
      : [];
  } catch {
    return [];
  }
}

const warningsOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((w): w is string => typeof w === 'string') : [];

function checkOptions(opts: {
  format?: string;
  quality?: number;
  expiresIn?: number;
}): void {
  if (
    opts.format !== undefined &&
    !(RENDER_FORMATS as readonly string[]).includes(opts.format)
  ) {
    throw new ImejisConfigError(
      `format must be one of ${RENDER_FORMATS.join(', ')}; got "${opts.format}".`,
    );
  }
  if (
    opts.quality !== undefined &&
    (!Number.isInteger(opts.quality) ||
      opts.quality < QUALITY_MIN ||
      opts.quality > QUALITY_MAX)
  ) {
    throw new ImejisConfigError(
      `quality must be a whole number from ${QUALITY_MIN} to ${QUALITY_MAX}; got ${opts.quality}.`,
    );
  }
  if (
    opts.expiresIn !== undefined &&
    (!Number.isInteger(opts.expiresIn) ||
      opts.expiresIn < 1 ||
      opts.expiresIn > EXPIRES_IN_MAX_MINUTES)
  ) {
    throw new ImejisConfigError(
      `expiresIn must be whole minutes from 1 to ${EXPIRES_IN_MAX_MINUTES}; got ${opts.expiresIn}.`,
    );
  }
}

/** Render controls are query params on the render host; never let them ride in the body. */
function cleanOverrides(overrides: Overrides | undefined): Overrides {
  const body: Overrides = {};
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (!key || value === undefined) continue;
    if ((RESERVED_RENDER_KEYS as readonly string[]).includes(key)) {
      throw new ImejisConfigError(
        `"${key}" is a render option, not a layer override. Pass it in the options argument instead.`,
      );
    }
    body[key] = value;
  }
  return body;
}

/** Design listing, search and fields. These need an access token. */
export class Designs {
  constructor(private readonly client: Imejis) {}

  /** One page of designs, newest first. */
  async list(options: ListDesignsOptions = {}): Promise<DesignPage> {
    const body = await this.client['apiGet'](
      this.client['api'].listDesigns(
        options.page ?? 1,
        options.limit ?? MAX_PAGE_SIZE,
      ),
    );
    return parseDesignPage(body);
  }

  /** Every design, page by page: `for await (const d of imejis.designs.iterate())`. */
  async *iterate(
    options: { pageSize?: number } = {},
  ): AsyncGenerator<DesignSummary> {
    for (let page = 1; ; page++) {
      const result = await this.list({ page, limit: options.pageSize });
      yield* result.designs;
      if (!result.hasNextPage || !result.designs.length) return;
    }
  }

  /**
   * Designs whose name contains `query` (case-insensitive), exact matches
   * first, then newest first.
   */
  async search(
    query: string,
    options: SearchDesignsOptions = {},
  ): Promise<DesignSummary[]> {
    const wanted = query.trim().toLowerCase();
    if (!wanted) return [];
    const maxPages = options.maxPages ?? 10;
    const limit = options.limit ?? 25;
    const exact: DesignSummary[] = [];
    const partial: DesignSummary[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const result = await this.list({ page });
      for (const design of result.designs) {
        const name = design.name.toLowerCase();
        if (name === wanted) exact.push(design);
        else if (name.includes(wanted)) partial.push(design);
      }
      if (exact.length + partial.length >= limit || !result.hasNextPage) break;
    }
    return [...exact, ...partial].slice(0, limit);
  }

  /** A design's render code, editable fields and sizes. */
  async config(designId: string): Promise<DesignConfig> {
    if (!designId) throw new ImejisConfigError('designId is required.');
    const parsed = parseRenderConfig(
      await this.client['apiGet'](this.client['api'].designConfig(designId)),
    );
    const code = parsed.render
      ? (parsed.render.split('?')[0] ?? '').split('/').filter(Boolean).pop()
      : undefined;
    return {
      id: designId,
      renderCode: code || designId,
      renderUrl: parsed.render,
      fields: sortFieldsForForm(parsed.fields),
      sizes: parsed.variations,
    };
  }

  /** The fields a render can override, text fields first. */
  async fields(designId: string): Promise<FieldSpec[]> {
    return (await this.config(designId)).fields;
  }

  /** The design's sizes (`master` first); empty for a single-size design. */
  async sizes(designId: string): Promise<SizeVariation[]> {
    return (await this.config(designId)).sizes;
  }
}

/**
 * The imejis client.
 *
 * ```ts
 * const imejis = new Imejis({ apiKey: process.env.IMEJIS_API_KEY });
 * const image = await imejis.render('etpd-V1CzPXpw', { 'title.text': 'Hello' });
 * ```
 */
export class Imejis {
  static readonly VERSION = VERSION;

  readonly designs: Designs;
  private readonly api: ApiEndpoints;
  private readonly renderHost: RenderEndpoints;

  private readonly apiKey?: string;
  private readonly accessToken?: string;
  private readonly renderKeyName: string;
  private readonly http: HttpOptions;
  private renderKeyPromise?: Promise<string>;
  private readonly codeCache = new Map<string, string>();

  constructor(options: ImejisOptions = {}) {
    this.apiKey = options.apiKey ?? env('IMEJIS_API_KEY');
    this.accessToken = options.accessToken ?? env('IMEJIS_ACCESS_TOKEN');
    if (!this.apiKey && !this.accessToken) {
      throw new ImejisConfigError(
        'Pass an apiKey (a render key from imejis Settings > API keys) or an OAuth accessToken, or set IMEJIS_API_KEY.',
      );
    }
    this.renderKeyName = options.renderKeyName ?? DEFAULT_RENDER_KEY_NAME;
    this.api = apiEndpoints(options.baseUrl ?? DEFAULT_API_BASE_URL);
    this.renderHost = renderEndpoints(
      options.renderBaseUrl ?? DEFAULT_RENDER_BASE_URL,
    );
    const fetchImpl =
      options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!fetchImpl) {
      throw new ImejisConfigError(
        'No fetch available. Use Node 18+ or pass options.fetch.',
      );
    }
    this.http = {
      fetch: fetchImpl,
      timeout: options.timeout ?? 60_000,
      maxRetries: Math.max(0, options.maxRetries ?? 2),
      userAgent: `imejis-node/${VERSION}`,
    };
    this.designs = new Designs(this);
  }

  // ── plumbing ──────────────────────────────────────────────────────────────

  private requireToken(): string {
    if (!this.accessToken) {
      throw new ImejisConfigError(
        'This call reads your imejis account, which needs an OAuth accessToken. An API key only renders.',
      );
    }
    return this.accessToken;
  }

  private async apiGet<T = unknown>(url: string): Promise<T> {
    const res = await send<T>(this.http, {
      method: 'GET',
      url,
      headers: { authorization: `Bearer ${this.requireToken()}` },
      expect: 'json',
    });
    return res.data;
  }

  private async apiPost<T = unknown>(url: string, body: unknown): Promise<T> {
    const res = await send<T>(this.http, {
      method: 'POST',
      url,
      headers: { authorization: `Bearer ${this.requireToken()}` },
      body,
      expect: 'json',
    });
    return res.data;
  }

  /** The render key: the one given, else one fetched or created over the access token. */
  private renderKey(): Promise<string> {
    if (this.apiKey) return Promise.resolve(this.apiKey);
    this.renderKeyPromise ??= this.fetchRenderKey().catch((err) => {
      this.renderKeyPromise = undefined;
      throw err;
    });
    return this.renderKeyPromise;
  }

  private async fetchRenderKey(): Promise<string> {
    const list = await this.apiGet<{ docs?: KeyDoc[] }>(
      `${this.api.apiKeys}?$limit=100`,
    );
    const docs = (list?.docs ?? []).filter((d) => !!d?.key);
    const reuse =
      docs.find((d) => d.name === this.renderKeyName && d.active !== false) ??
      docs.find((d) => d.active);
    if (reuse?.key) return reuse.key;
    const created = await this.apiPost<KeyDoc>(this.api.apiKeysCreate, {
      name: this.renderKeyName,
    });
    if (!created?.key) {
      throw new ImejisError(
        'imejis could not provide a render key for this account. Create an API key in imejis settings and pass it as apiKey.',
      );
    }
    return created.key;
  }

  /**
   * The render host takes a design's short render code. A 24-character id
   * (what `designs.list()` returns as `id`) is looked up once, with the access
   * token, and cached.
   */
  private async renderCode(design: string): Promise<string> {
    if (!design)
      throw new ImejisConfigError('A design render code or id is required.');
    if (!MONGO_ID.test(design) || !this.accessToken) return design;
    const cached = this.codeCache.get(design);
    if (cached) return cached;
    const { renderCode } = await this.designs.config(design);
    this.codeCache.set(design, renderCode);
    return renderCode;
  }

  private async renderCall<T>(
    req: Omit<HttpRequest, 'headers' | 'method'>,
  ): Promise<{ data: T; headers: Headers }> {
    const key = await this.renderKey();
    return send<T>(this.http, {
      ...req,
      method: 'POST',
      headers: { 'dma-api-key': key },
    });
  }

  // ── account ───────────────────────────────────────────────────────────────

  /** The signed-in person (needs an access token). A cheap connection test. */
  async profile(): Promise<Profile> {
    return this.apiGet<Profile>(this.api.profile);
  }

  // ── rendering ─────────────────────────────────────────────────────────────

  /**
   * Render a design and get the image bytes. Nothing is stored.
   *
   * @param design  the render code (or, with an access token, the design id)
   * @param overrides  layer values, e.g. `{ 'title.text': 'Hello' }`
   */
  async render(
    design: string,
    overrides?: Overrides,
    options: RenderOptions = {},
  ): Promise<RenderedImage> {
    checkOptions(options);
    const code = await this.renderCode(design);
    const { data, headers } = await this.renderCall<Uint8Array>({
      url: this.renderHost.render(code),
      query: {
        delivery: 'stream',
        format: options.format,
        quality: options.quality,
        variation: options.size,
      },
      body: cleanOverrides(overrides),
      expect: 'bytes',
    });
    const contentType =
      headers.get('content-type')?.split(';')[0]?.trim() ||
      mimeTypeFor(options.format);
    const fromType = contentType.split('/')[1];
    return {
      data,
      contentType,
      format:
        options.format ??
        (fromType === 'jpeg' ? 'jpeg' : extensionFor(fromType)),
      warnings: decodeWarnings(headers.get('x-dma-warnings')),
    };
  }

  /** Render, store publicly on imejis and return a permanent URL. */
  async renderToUrl(
    design: string,
    overrides?: Overrides,
    options: RenderOptions = {},
  ): Promise<StoredRender> {
    return this.renderStored(design, overrides, 'hosted', options);
  }

  /** Render, store privately and return a signed URL that expires (default 60 minutes). */
  async renderSignedUrl(
    design: string,
    overrides?: Overrides,
    options: SignedUrlOptions = {},
  ): Promise<StoredRender> {
    return this.renderStored(design, overrides, 'signed', options);
  }

  private async renderStored(
    design: string,
    overrides: Overrides | undefined,
    delivery: 'hosted' | 'signed',
    options: SignedUrlOptions,
  ): Promise<StoredRender> {
    checkOptions(options);
    const code = await this.renderCode(design);
    const { data } = await this.renderCall<Record<string, unknown>>({
      url: this.renderHost.render(code),
      query: {
        delivery,
        format: options.format,
        quality: options.quality,
        variation: options.size,
        expiresIn: delivery === 'signed' ? options.expiresIn : undefined,
      },
      body: cleanOverrides(overrides),
      expect: 'json',
    });
    const stored = parseStoredImage(data);
    if (!stored) {
      throw new ImejisError('imejis answered without an image URL.', {
        body: data,
      });
    }
    return { ...stored, warnings: warningsOf(data?.warnings) };
  }

  /**
   * Render one design in several sizes with the same values, each stored and
   * returned as a URL. Without `sizes`, renders every size the design has.
   */
  async renderAllSizes(
    design: string,
    overrides?: Overrides,
    options: AllSizesOptions = {},
  ): Promise<BulkResponse> {
    checkOptions(options);
    const picked = (options.sizes ?? []).filter(Boolean);
    let sizes: string[] | 'all';
    let code: string;
    if (picked.length) {
      code = await this.renderCode(design);
      sizes = picked;
    } else if (this.accessToken) {
      const config = await this.designs.config(design);
      code = config.renderCode;
      sizes = config.sizes.map((s) => s.id);
      if (!sizes.length) sizes = ['master'];
    } else {
      // The render host expands "all" to master plus each of the design's sizes.
      code = await this.renderCode(design);
      sizes = 'all';
    }
    if (Array.isArray(sizes) && sizes.length > BULK_MAX_ITEMS) {
      throw new ImejisConfigError(
        `Too many sizes: ${sizes.length}. One call renders at most ${BULK_MAX_ITEMS}; pass fewer in options.sizes.`,
      );
    }
    const delivery = options.delivery ?? 'hosted';
    return this.postBulk({
      designId: code,
      variations: sizes,
      overrides: cleanOverrides(overrides),
      delivery,
      format: options.format,
      quality: options.quality,
      expiresIn: delivery === 'signed' ? options.expiresIn : undefined,
    });
  }

  /**
   * Render up to 25 items (any mix of designs, sizes and values) in one call,
   * each stored and returned as a URL, in input order. A failed item does not
   * stop the others; check each result's `ok`.
   */
  async renderBulk(
    items: BulkItem[],
    options: BulkOptions = {},
  ): Promise<BulkResponse> {
    checkOptions(options);
    if (!items.length)
      throw new ImejisConfigError('renderBulk needs at least one item.');
    if (items.length > BULK_MAX_ITEMS) {
      throw new ImejisConfigError(
        `Too many items: ${items.length}. One call renders at most ${BULK_MAX_ITEMS}; split the batch.`,
      );
    }
    const resolved = await Promise.all(
      items.map(async (item) => {
        checkOptions(item);
        return {
          designId: await this.renderCode(item.design),
          variation: item.size,
          overrides: cleanOverrides(item.overrides),
          format: item.format,
          quality: item.quality,
          filename: item.filename,
        };
      }),
    );
    const delivery = options.delivery ?? 'hosted';
    return this.postBulk({
      items: resolved,
      delivery,
      format: options.format,
      quality: options.quality,
      expiresIn: delivery === 'signed' ? options.expiresIn : undefined,
    });
  }

  private async postBulk(body: Record<string, unknown>): Promise<BulkResponse> {
    const clean = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
    const { data } = await this.renderCall<{ results?: RawBulkRow[] }>({
      url: this.renderHost.bulk,
      body: clean,
      expect: 'json',
    });
    const results: BulkResult[] = (data?.results ?? []).map((row, i) => {
      const stored = parseStoredImage(row);
      const ok = row.success !== false && !!stored?.url;
      return {
        index: typeof row.index === 'number' ? row.index : i,
        ok,
        designId: String(row.designId ?? ''),
        size: row.variation,
        url: stored?.url,
        format: stored?.format,
        expiresAt: stored?.expiresAt,
        filename: row.filename,
        error: ok ? undefined : (row.error ?? 'render failed'),
        warnings: warningsOf(row.warnings),
      };
    });
    const succeeded = results.filter((r) => r.ok).length;
    return { results, succeeded, failed: results.length - succeeded };
  }
}
