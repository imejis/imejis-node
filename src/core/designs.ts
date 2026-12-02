// GENERATED: copied from integrations/core/src in the imejis monorepo when
// this repo was exported. Edit it there, not here.

/**
 * The design list, normalised. `GET /designs/v2` answers with a paginate page
 * (`{ docs, totalDocs, page, totalPages, hasNextPage, ... }`); older callers and
 * tests may hand a bare array. Either way the integrations get the same rows.
 */

export interface DesignSummary {
  /** The Mongo id: what every `/designs/v2/{id}` route is addressed by. */
  id: string;
  name: string;
  /** The short render code used in render URLs and editor links. */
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

type Raw = Record<string, unknown>;

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v ? v : undefined;

const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

const date = (v: unknown): string | undefined => {
  if (typeof v === 'string' && v) return v;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
  return undefined;
};

export function toDesignSummary(raw: Raw): DesignSummary | null {
  const id = str(raw._id) ?? str(raw.id);
  if (!id) return null;
  const dimension = (raw.dimension ?? raw.dimensions) as Raw | undefined;
  return {
    id,
    name: str(raw.name) ?? 'Untitled design',
    renderCode: str(raw.designId) ?? id,
    thumbnail: str(raw.thumbnail),
    width: num(dimension?.width),
    height: num(dimension?.height),
    createdAt: date(raw.createdAt),
    updatedAt: date(raw.updatedAt),
  };
}

export function parseDesignPage(body: unknown): DesignPage {
  const docs: unknown[] = Array.isArray(body)
    ? body
    : body && typeof body === 'object' && Array.isArray((body as Raw).docs)
      ? ((body as Raw).docs as unknown[])
      : [];
  const meta = (Array.isArray(body) ? {} : (body ?? {})) as Raw;
  const designs = docs
    .filter((d): d is Raw => !!d && typeof d === 'object')
    .map(toDesignSummary)
    .filter((d): d is DesignSummary => d !== null);
  return {
    designs,
    page: num(meta.page) ?? 1,
    hasNextPage: meta.hasNextPage === true,
    total: num(meta.totalDocs),
  };
}

/** A label that tells two same-named designs apart in a dropdown. */
export function designLabel(design: DesignSummary): string {
  return design.width && design.height
    ? `${design.name} (${design.width}×${design.height})`
    : design.name;
}
