// GENERATED: copied from integrations/core/src in the imejis monorepo when
// this repo was exported. Edit it there, not here.

/**
 * Build the JSON body for an export call from what the user filled in.
 *
 * Only fields the user actually filled are sent: an empty field keeps the
 * design's own value. Values arrive as strings from most platforms, so each is
 * coerced back to the type its field declared (number, boolean, JSON).
 */
import type { FieldSpec } from './fields';
import { RESERVED_RENDER_KEYS } from './endpoints';

export type OverrideValue = string | number | boolean | unknown[] | object;

export class OverrideError extends Error {
  constructor(
    public readonly field: string,
    message: string,
  ) {
    super(message);
    this.name = 'OverrideError';
  }
}

/** JSON.parse without throwing, so callers raise their own error type. */
function parseJson(
  text: string,
): { ok: true; value: OverrideValue } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as OverrideValue };
  } catch {
    return { ok: false };
  }
}

const isEmpty = (v: unknown) =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

function coerce(field: FieldSpec, raw: unknown): OverrideValue {
  switch (field.kind) {
    case 'number': {
      if (typeof raw === 'number') return raw;
      const n = Number(String(raw).trim());
      if (!Number.isFinite(n)) {
        throw new OverrideError(
          field.key,
          `"${field.label}" needs a number, got "${String(raw)}".`,
        );
      }
      return n;
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return raw;
      const s = String(raw).trim().toLowerCase();
      if (['true', 'yes', '1', 'on'].includes(s)) return true;
      if (['false', 'no', '0', 'off'].includes(s)) return false;
      throw new OverrideError(
        field.key,
        `"${field.label}" needs true or false, got "${String(raw)}".`,
      );
    }
    case 'json': {
      if (typeof raw === 'object') return raw as object;
      const parsed = parseJson(String(raw));
      if (!parsed.ok) {
        throw new OverrideError(
          field.key,
          `"${field.label}" needs valid JSON, e.g. [10, 20, 30].`,
        );
      }
      return parsed.value;
    }
    default:
      return typeof raw === 'string' ? raw : String(raw);
  }
}

/**
 * @param fields  the design's fields (from `configToFields`)
 * @param input   values keyed the way the platform stored them
 * @param keyOf   how the platform named each field's input (defaults to the dot path)
 */
export function buildOverrides(
  fields: FieldSpec[],
  input: Record<string, unknown>,
  keyOf: (field: FieldSpec) => string = (f) => f.key,
): Record<string, OverrideValue> {
  const body: Record<string, OverrideValue> = {};
  for (const field of fields) {
    const raw = input[keyOf(field)];
    if (isEmpty(raw)) continue;
    body[field.key] = coerce(field, raw);
  }
  return body;
}

/**
 * Overrides for when the platform can't load the design's fields (a raw
 * key/value list the user typed). Drops render-control keys so a typo like
 * `format` can't change the output type through the back door.
 */
export function sanitiseFreeformOverrides(
  input: Record<string, unknown>,
): Record<string, OverrideValue> {
  const body: Record<string, OverrideValue> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!key || isEmpty(value)) continue;
    if ((RESERVED_RENDER_KEYS as readonly string[]).includes(key)) continue;
    body[key] = value as OverrideValue;
  }
  return body;
}
