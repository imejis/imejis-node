// GENERATED: copied from integrations/core/src in the imejis monorepo when
// this repo was exported. Edit it there, not here.

/**
 * Where every integration talks to imejis, and how each call is shaped.
 *
 * All of these live on the API host and take the OAuth Bearer token that the
 * BuildBase app-bridge mints (`/auth/buildbase/oauth2/token`). The render host
 * (`render.imejis.io`) takes only the `dma-api-key` render key, so an OAuth
 * integration renders through the API host's `/designs/v2/{id}/export*` family
 * instead. Each export costs one render from the workspace quota and is
 * refunded if the render fails.
 */

export const DEFAULT_API_BASE_URL = 'https://api.imejis.io';
export const DEFAULT_RENDER_BASE_URL = 'https://render.imejis.io';
export const DEFAULT_APP_URL = 'https://app.imejis.io';

/** BuildBase authorization server for the imejis org. */
export const DEFAULT_AUTH_BASE_URL = 'https://api.console.buildbase.app';
/** The imejis org on BuildBase (public, part of every authorize URL). */
const IMEJIS_ORG = '69de35486f55ea877a8b95fc';
export const DEFAULT_AUTH_ORG_ID = IMEJIS_ORG;

export const RENDER_FORMATS = ['png', 'jpeg', 'webp', 'pdf'] as const;
export type RenderFormat = (typeof RENDER_FORMATS)[number];

export const QUALITY_MIN = 1;
export const QUALITY_MAX = 100;

/** Signed-URL lifetime limits, in minutes (the API's defaults). */
export const EXPIRES_IN_DEFAULT_MINUTES = 60;
export const EXPIRES_IN_MAX_MINUTES = 7 * 24 * 60;

export const DELIVERY = {
  /** The image bytes in the response. */
  FILE: 'file',
  /** Stored, public, permanent URL. */
  HOSTED: 'hosted',
  /** Stored privately, expiring signed URL. */
  SIGNED: 'signed',
} as const;
export type Delivery = (typeof DELIVERY)[keyof typeof DELIVERY];

/** Body/query keys the export routes treat as render controls, never as overrides. */
export const RESERVED_RENDER_KEYS = [
  'format',
  'quality',
  'delivery',
  'expiresIn',
  'variation',
  'draft',
  'webhookUrl',
] as const;

/** Largest page the API serves for list endpoints. */
export const MAX_PAGE_SIZE = 100;

const trimSlash = (url: string) => url.replace(/\/+$/, '');
const enc = encodeURIComponent;

export interface AuthEndpoints {
  authorize: string;
  token: string;
}

/** BuildBase's OAuth endpoints for an org (`?org=` is how BuildBase scopes them). */
export function authEndpoints(
  authBaseUrl: string = DEFAULT_AUTH_BASE_URL,
  orgId: string = DEFAULT_AUTH_ORG_ID,
): AuthEndpoints {
  const base = trimSlash(authBaseUrl);
  return {
    authorize: `${base}/api/v1/auth/oauth2/authorize?org=${enc(orgId)}`,
    token: `${base}/api/v1/auth/oauth2/token?org=${enc(orgId)}`,
  };
}

export interface ApiEndpoints {
  /** `GET` — the signed-in person's id, name and email. Good as a connection test. */
  profile: string;
  /** `GET` — one page of v2 designs, newest first. */
  listDesigns: (page?: number, limit?: number) => string;
  /** `GET` — one design. */
  design: (designId: string) => string;
  /** `GET` — the design's render URL, dynamic fields and size variations. */
  designConfig: (designId: string) => string;
  /** `POST` — render and return the image bytes. */
  exportFile: (designId: string) => string;
  /** `POST` — render, store publicly, return `{ url }`. */
  exportHosted: (designId: string) => string;
  /** `POST` — render, store privately, return `{ url, expiresAt }`. */
  exportSigned: (designId: string) => string;
  /** `POST` — queue a stored render; calls `webhookUrl` when it finishes. */
  exportJob: (designId: string) => string;
  /** `GET` — poll a queued render. */
  exportStatus: (exportId: string) => string;
  /** `POST` — copy a template into a new design. */
  designFromTemplate: (templateId: string) => string;
  /** `GET` — the signed-in person's render keys (`docs[].key` is the value). */
  apiKeys: string;
  /** `POST {name}` — create a render key; the created doc carries `key`. */
  apiKeysCreate: string;
}

export function apiEndpoints(
  apiBaseUrl: string = DEFAULT_API_BASE_URL,
): ApiEndpoints {
  const base = trimSlash(apiBaseUrl);
  const design = (id: string) => `${base}/designs/v2/${enc(id)}`;
  return {
    profile: `${base}/auth/buildbase/oauth2/profile`,
    listDesigns: (page = 1, limit = MAX_PAGE_SIZE) =>
      `${base}/designs/v2?$page=${Math.max(1, Math.floor(page))}&$limit=${Math.min(
        MAX_PAGE_SIZE,
        Math.max(1, Math.floor(limit)),
      )}`,
    design,
    designConfig: (id) => `${design(id)}/config`,
    exportFile: (id) => `${design(id)}/export`,
    exportHosted: (id) => `${design(id)}/export/driver-upload`,
    exportSigned: (id) => `${design(id)}/export/signed-url`,
    exportJob: (id) => `${design(id)}/export/jobs`,
    exportStatus: (exportId) => `${base}/analytics/exports/${enc(exportId)}`,
    designFromTemplate: (templateId) =>
      `${base}/designs/v2/from-template/${enc(templateId)}`,
    apiKeys: `${base}/settings/api-keys`,
    apiKeysCreate: `${base}/settings/api-keys/create`,
  };
}

export interface RenderEndpoints {
  /** `POST` — render a design on the render host with the `dma-api-key`. */
  render: (designId: string) => string;
  /** `POST` — render up to `BULK_MAX_ITEMS` in one call; returns a results array. */
  bulk: string;
}

/** Most renders a single bulk call accepts (the render host's cap). */
export const BULK_MAX_ITEMS = 25;

/**
 * The render host (`render.imejis.io`). Unlike the API host's export routes,
 * it authenticates with the `dma-api-key` render key and takes the delivery
 * mode (`stream`/`hosted`/`signed`) plus `format`/`quality`/`variation`/
 * `expiresIn` as query params; the JSON body is the flat `layer.property`
 * overrides. It does not run the API's owner check, so a workspace's key
 * renders any of that workspace's designs.
 */
export function renderEndpoints(
  renderBaseUrl: string = DEFAULT_RENDER_BASE_URL,
): RenderEndpoints {
  const base = trimSlash(renderBaseUrl);
  return {
    render: (designId) => `${base}/v1/${enc(designId)}`,
    bulk: `${base}/bulk`,
  };
}

/** Map an integration delivery choice to the render host's `delivery` param. */
export function toRenderDelivery(
  output: string,
): 'stream' | 'hosted' | 'signed' {
  if (output === DELIVERY.HOSTED) return 'hosted';
  if (output === DELIVERY.SIGNED) return 'signed';
  return 'stream';
}

/**
 * The editor link for a design, for "open in imejis" outputs. Takes the short
 * render code (the design's `designId` field), as the app's own links do.
 */
export function designEditorUrl(
  renderCode: string,
  appUrl: string = DEFAULT_APP_URL,
): string {
  return `${trimSlash(appUrl)}/designs-v2/view?id=${enc(renderCode)}`;
}
