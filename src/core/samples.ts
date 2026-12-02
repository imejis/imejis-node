// GENERATED: copied from integrations/core/src in the imejis monorepo when
// this repo was exported. Edit it there, not here.

/**
 * Stored-render responses, normalised, plus the sample rows platforms show
 * before a user's first real run.
 *
 * `/export/driver-upload` answers `{ success, file: { publicUrl, ... } }` and
 * `/export/signed-url` answers `{ success, url, expiresAt, format, file }`.
 */
import type { RenderFormat } from './endpoints';

export interface StoredImage {
  url: string;
  /** Signed delivery only. */
  expiresAt?: string;
  format?: string;
  /** Bytes, when the API reports it. */
  size?: number;
}

type Raw = Record<string, unknown>;

export function parseStoredImage(body: unknown): StoredImage | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Raw;
  const file = (b.file ?? {}) as Raw;
  const url =
    (typeof b.url === 'string' && b.url) ||
    (typeof file.publicUrl === 'string' && file.publicUrl) ||
    (typeof file.url === 'string' && file.url) ||
    '';
  if (!url) return null;
  const size =
    typeof file.size === 'number'
      ? file.size
      : typeof b.size === 'number'
        ? b.size
        : undefined;
  return {
    url,
    expiresAt: typeof b.expiresAt === 'string' ? b.expiresAt : undefined,
    format:
      typeof b.format === 'string'
        ? b.format
        : typeof file.format === 'string'
          ? file.format
          : undefined,
    size,
  };
}

export function extensionFor(
  format: RenderFormat | string | undefined,
): string {
  switch (format) {
    case 'jpeg':
    case 'jpg':
      return 'jpg';
    case 'webp':
      return 'webp';
    case 'pdf':
      return 'pdf';
    default:
      return 'png';
  }
}

export function mimeTypeFor(format: RenderFormat | string | undefined): string {
  switch (extensionFor(format)) {
    case 'jpg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'pdf':
      return 'application/pdf';
    default:
      return 'image/png';
  }
}

/** A safe file name for a render, e.g. `summer-sale-banner.png`. */
export function fileNameFor(
  designName: string | undefined,
  format: RenderFormat | string | undefined,
): string {
  const base =
    (designName ?? '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_-]+/g, '-')
      .slice(0, 80) || 'imejis-render';
  return `${base}.${extensionFor(format)}`;
}

export const SAMPLE_DESIGN = {
  id: '6650f1c2a1b2c3d4e5f60718',
  name: 'Sample: Open Graph card',
  renderCode: 'abc123xyz',
  width: 1200,
  height: 630,
  createdAt: '2026-11-01T10:00:00.000Z',
} as const;

export const SAMPLE_RENDER = {
  design_id: SAMPLE_DESIGN.id,
  design_name: SAMPLE_DESIGN.name,
  format: 'png',
  url: 'https://storage.googleapis.com/imejis-renders/sample/open-graph-card.png',
  expires_at: null as string | null,
} as const;
