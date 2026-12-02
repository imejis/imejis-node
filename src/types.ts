/*
 * Public types. They mirror the shared integrations core's types (a test
 * checks they stay assignable both ways) but are declared here, so the
 * published typings stand alone.
 */

export type RenderFormat = 'png' | 'jpeg' | 'webp' | 'pdf';

/** A design as listed. */
export interface DesignSummary {
  /** The design id: what `designs.config()` and the API's routes take. */
  id: string;
  name: string;
  /** The short render code the render host takes (also in editor links). */
  renderCode: string;
  thumbnail?: string;
  width?: number;
  height?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface DesignPage {
  designs: DesignSummary[];
  page: number;
  hasNextPage: boolean;
  total?: number;
}

export type FieldKind =
  'text' | 'number' | 'boolean' | 'color' | 'image' | 'json';

/** One value a render can override. */
export interface FieldSpec {
  /** The override key, e.g. `headline.text`. */
  key: string;
  /** The layer key, e.g. `headline`. */
  layer: string;
  /** The property within the layer, e.g. `text`. */
  property: string;
  /** Human label, e.g. `headline: Text`. */
  label: string;
  kind: FieldKind;
  /** The design's current value. JSON fields carry it as a JSON string. */
  defaultValue?: string | number | boolean;
  helpText: string;
}

/** One size of a multi-size design. */
export interface SizeVariation {
  /** Pass as `size` (or in `sizes`) to render it. `master` is the main size. */
  id: string;
  name: string;
  width?: number;
  height?: number;
}

/**
 * Layer overrides for a render, keyed `layer.property` (`{ 'headline.text':
 * 'Hi' }`) or nested by layer (`{ headline: { text: 'Hi' } }`). Keys come
 * from `designs.fields()`. Anything left out keeps the design's own value.
 */
export type Overrides = Record<string, unknown>;

export interface RenderOptions {
  /** Output format. Defaults to the render host's default (png). */
  format?: RenderFormat;
  /** 1-100, used by jpeg (and webp). */
  quality?: number;
  /** A size id from `designs.sizes()`; omit for the design's main size. */
  size?: string;
}

export interface SignedUrlOptions extends RenderOptions {
  /** Minutes the URL stays valid: 1 to 10080 (7 days). Default 60. */
  expiresIn?: number;
}

/** A render returned as bytes. */
export interface RenderedImage {
  /** The image (or PDF) bytes. */
  data: Uint8Array;
  /** e.g. `image/png`. */
  contentType: string;
  /** e.g. `png`. */
  format: string;
  /** Advisory notes from the renderer, e.g. an override key that matched no layer. */
  warnings: string[];
}

/** A render stored by imejis, returned as a URL. */
export interface StoredRender {
  url: string;
  format?: string;
  /** Bytes, when imejis reports it. */
  size?: number;
  /** Signed URLs only: when the URL stops working (ISO 8601). */
  expiresAt?: string;
  warnings: string[];
}

export interface DesignConfig {
  /** The design id you asked about. */
  id: string;
  /** The short render code the render host takes. */
  renderCode: string;
  /** The render URL for the main size. */
  renderUrl?: string;
  /** Every field a render can override, text fields first. */
  fields: FieldSpec[];
  /** Sizes, `master` first. Empty for a design with one size. */
  sizes: SizeVariation[];
}

export interface ListDesignsOptions {
  /** 1-based page. Default 1. */
  page?: number;
  /** 1-100. Default 100. */
  limit?: number;
}

export interface SearchDesignsOptions {
  /** Most pages (of 100) to scan. Default 10. */
  maxPages?: number;
  /** Most results to return. Default 25. */
  limit?: number;
}

export interface AllSizesOptions {
  /** Size ids to render. Default: every size of the design. */
  sizes?: string[];
  /** `hosted` (public, permanent) or `signed` (private, expiring). Default `hosted`. */
  delivery?: 'hosted' | 'signed';
  format?: RenderFormat;
  quality?: number;
  /** Signed delivery only: minutes the URLs stay valid. */
  expiresIn?: number;
}

export interface BulkItem {
  /** Render code (or, with an access token, the design id). */
  design: string;
  overrides?: Overrides;
  size?: string;
  format?: RenderFormat;
  quality?: number;
  filename?: string;
}

export interface BulkOptions {
  delivery?: 'hosted' | 'signed';
  format?: RenderFormat;
  quality?: number;
  expiresIn?: number;
}

/** One row of a bulk or all-sizes render, in input order. */
export interface BulkResult {
  index: number;
  ok: boolean;
  designId: string;
  size?: string;
  url?: string;
  format?: string;
  expiresAt?: string;
  filename?: string;
  /** Why this item failed; the other items still rendered. */
  error?: string;
  warnings: string[];
}

export interface BulkResponse {
  results: BulkResult[];
  succeeded: number;
  failed: number;
}

export interface Profile {
  id?: string;
  name?: string;
  email?: string;
  [key: string]: unknown;
}

export type Design = DesignSummary;
