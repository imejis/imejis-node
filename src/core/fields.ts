// GENERATED: copied from integrations/core/src in the imejis monorepo when
// this repo was exported. Edit it there, not here.

/**
 * Turn a design's render config (`GET /designs/v2/{id}/config`) into the input
 * fields an automation platform shows once a design is picked.
 *
 * The config lists every layer the designer marked dynamic, keyed by the
 * layer's `key`, with the properties that layer type lets a render override:
 *
 *   { data: { pure: { headline: { text: "Hi", color: "#000" }, logo: { image: "https://…" } } } }
 *
 * Each property becomes one field keyed `headline.text`, `logo.image`, … (the
 * dot path the render API accepts). Scalar defaults become text, number or
 * true/false fields; arrays and objects (chart data, table rows) become a JSON
 * text field that `buildOverrides` parses back before sending.
 */

export type FieldKind =
  'text' | 'number' | 'boolean' | 'color' | 'image' | 'json';

export interface FieldSpec {
  /** Dot path the render API takes, e.g. `headline.text`. */
  key: string;
  /** The layer key, e.g. `headline`. */
  layer: string;
  /** The property within the layer, e.g. `text`. */
  property: string;
  /** Human label, e.g. `headline: Text`. */
  label: string;
  kind: FieldKind;
  /** The design's current value, as the field's placeholder/default. */
  defaultValue?: string | number | boolean;
  helpText: string;
}

export interface SizeVariation {
  id: string;
  name: string;
  width?: number;
  height?: number;
}

export interface RenderConfig {
  render?: string;
  fields: FieldSpec[];
  variations: SizeVariation[];
}

type Raw = Record<string, unknown>;

/** `fillColor` → `Fill color`, `colorDark` → `Color dark`. */
export function humanise(property: string): string {
  const words = property
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const IMAGE_PROPS = new Set(['image', 'src']);

function kindOf(property: string, value: unknown): FieldKind {
  if (IMAGE_PROPS.has(property)) return 'image';
  if (Array.isArray(value) || (value !== null && typeof value === 'object')) {
    return 'json';
  }
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (/colou?r$/i.test(property) || /^colou?r/i.test(property)) return 'color';
  return 'text';
}

function helpFor(kind: FieldKind, layer: string, property: string): string {
  switch (kind) {
    case 'image':
      return `Public URL of the image to place in the "${layer}" layer.`;
    case 'color':
      return `A CSS color such as #1f2937 or transparent, for "${layer}" ${humanise(property).toLowerCase()}.`;
    case 'json':
      return `JSON for "${layer}" ${humanise(property).toLowerCase()}, e.g. [10, 20, 30]. Leave empty to keep the design's value.`;
    case 'number':
      return `A number for "${layer}" ${humanise(property).toLowerCase()}. Leave empty to keep the design's value.`;
    case 'boolean':
      return `true or false for "${layer}" ${humanise(property).toLowerCase()}.`;
    default:
      return `Text for the "${layer}" layer. Leave empty to keep the design's value.`;
  }
}

function defaultOf(
  kind: FieldKind,
  value: unknown,
): string | number | boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (kind === 'json') {
    const json = JSON.stringify(value);
    return json === '[]' || json === '{}' ? undefined : json;
  }
  if (typeof value === 'string') return value === '' ? undefined : value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return undefined;
}

/** The fields of one config body. Order follows the design's layer order. */
export function configToFields(config: unknown): FieldSpec[] {
  const data = ((config as Raw | undefined)?.data ?? {}) as Raw;
  const pure = (data.pure ?? {}) as Raw;
  const fields: FieldSpec[] = [];
  for (const [layer, props] of Object.entries(pure)) {
    if (!props || typeof props !== 'object' || Array.isArray(props)) continue;
    for (const [property, value] of Object.entries(props as Raw)) {
      if (value === undefined) continue;
      const kind = kindOf(property, value);
      fields.push({
        key: `${layer}.${property}`,
        layer,
        property,
        label: `${layer}: ${humanise(property)}`,
        kind,
        defaultValue: defaultOf(kind, value),
        helpText: helpFor(kind, layer, property),
      });
    }
  }
  return fields;
}

export function configToVariations(config: unknown): SizeVariation[] {
  const list = (config as Raw | undefined)?.variations;
  if (!Array.isArray(list)) return [];
  return list
    .filter((v): v is Raw => !!v && typeof v === 'object')
    .map((v) => {
      const dims = (v.dimensions ?? {}) as Raw;
      return {
        id: String(v.id ?? ''),
        name: String(v.name ?? v.id ?? ''),
        width: typeof dims.width === 'number' ? dims.width : undefined,
        height: typeof dims.height === 'number' ? dims.height : undefined,
      };
    })
    .filter((v) => v.id);
}

export function parseRenderConfig(config: unknown): RenderConfig {
  const render = (config as Raw | undefined)?.render;
  return {
    render: typeof render === 'string' ? render : undefined,
    fields: configToFields(config),
    variations: configToVariations(config),
  };
}

/**
 * Text fields are the usual thing to fill in, so they go first; styling
 * fields (colors, opacity, borders) after. Within each group, design order.
 */
export function sortFieldsForForm(fields: FieldSpec[]): FieldSpec[] {
  const rank = (f: FieldSpec) => {
    if (
      f.kind === 'image' ||
      ['text', 'value', 'label', 'data'].includes(f.property)
    ) {
      return 0;
    }
    if (f.kind === 'json') return 1;
    return 2;
  };
  return fields
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i)
    .map(({ f }) => f);
}

/**
 * A field key safe for platforms that only allow `[A-Za-z0-9_]` in input names
 * (Zapier's KeySchema, Make's parameter names). Deterministic and collision
 * free: every other character becomes `_<hex code>_`, so `headline.text` is
 * `f_headline_2e_text`. Stable across reloads, so saved Zaps keep their values.
 */
export function safeInputKey(fieldKey: string): string {
  return (
    'f_' +
    fieldKey.replace(
      /[^A-Za-z0-9]/g,
      (ch) => `_${ch.charCodeAt(0).toString(16)}_`,
    )
  );
}
