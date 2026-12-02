import * as core from './core';
import type { RenderFormat } from './types';

/** Most renders one `renderBulk` / `renderAllSizes` call takes. */
export const BULK_MAX_ITEMS: number = core.BULK_MAX_ITEMS;
/** Longest a signed URL can live, in minutes (7 days). */
export const EXPIRES_IN_MAX_MINUTES: number = core.EXPIRES_IN_MAX_MINUTES;
/** Every output format a render takes. */
export const RENDER_FORMATS: readonly RenderFormat[] = core.RENDER_FORMATS;
