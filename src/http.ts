/**
 * One HTTP path for every call: timeout, retries with backoff, and errors
 * mapped to `ImejisError` subclasses. Uses the global `fetch` (Node 18+, Bun,
 * Deno, edge runtimes) unless the caller passes their own.
 */
import { softFailureMessage } from './core';
import {
  ConnectionError,
  ImejisError,
  TimeoutError,
  errorFromResponse,
} from './errors';

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface HttpOptions {
  fetch: FetchLike;
  timeout: number;
  maxRetries: number;
  userAgent: string;
  /** Test hook: how long to wait before retry `attempt` (from 1). */
  sleep?: (ms: number) => Promise<void>;
}

export interface HttpRequest {
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  /** `bytes` returns the raw body; `json` parses it. */
  expect: 'json' | 'bytes';
}

export interface HttpResponse<T> {
  data: T;
  headers: Headers;
  status: number;
}

const RETRY_STATUSES = new Set([408, 409, 500, 502, 503, 504]);

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Exponential backoff with jitter: ~0.5s, 1s, 2s … capped at 8s. */
export function backoffMs(attempt: number): number {
  const base = Math.min(8000, 500 * 2 ** (attempt - 1));
  return Math.round(base * (0.75 + Math.random() * 0.5));
}

/** `Retry-After` in seconds or as an HTTP date, in ms; capped at 60s. */
export function retryAfterMs(headers: Headers): number | undefined {
  const value = headers.get('retry-after');
  if (!value) return undefined;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, 60_000) : undefined;
}

/**
 * A 429 is retried only when the server says when (`Retry-After`): imejis
 * answers a spent render quota with 429 too, and retrying that cannot help.
 */
function shouldRetry(status: number, headers: Headers): boolean {
  if (RETRY_STATUSES.has(status)) return true;
  return status === 429 && retryAfterMs(headers) !== undefined;
}

function withQuery(url: string, query: HttpRequest['query']): string {
  if (!query) return url;
  const u = new URL(url);
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined) u.searchParams.set(k, String(v));
  }
  return u.toString();
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => '');
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function send<T>(
  opts: HttpOptions,
  req: HttpRequest,
): Promise<HttpResponse<T>> {
  const sleep = opts.sleep ?? defaultSleep;
  const url = withQuery(req.url, req.query);
  const headers: Record<string, string> = {
    accept: req.expect === 'json' ? 'application/json' : '*/*',
    'user-agent': opts.userAgent,
    ...req.headers,
  };
  let payload: string | undefined;
  if (req.body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(req.body);
  }

  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeout);
    let response: Response;
    try {
      response = await opts.fetch(url, {
        method: req.method,
        headers,
        body: payload,
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const timedOut = controller.signal.aborted;
      if (attempt < opts.maxRetries) {
        await sleep(backoffMs(attempt + 1));
        continue;
      }
      throw timedOut
        ? new TimeoutError(`imejis did not answer within ${opts.timeout} ms.`, {
            cause: err,
          })
        : new ConnectionError(
            `Could not reach imejis: ${err instanceof Error ? err.message : String(err)}`,
            { cause: err },
          );
    }

    try {
      if (!response.ok) {
        if (
          attempt < opts.maxRetries &&
          shouldRetry(response.status, response.headers)
        ) {
          // Drain so the connection can be reused.
          await response.arrayBuffer().catch(() => undefined);
          await sleep(retryAfterMs(response.headers) ?? backoffMs(attempt + 1));
          continue;
        }
        throw errorFromResponse(
          response.status,
          await readBody(response),
          response.headers.get('x-request-id') ?? undefined,
        );
      }

      if (req.expect === 'bytes') {
        const data = new Uint8Array(await response.arrayBuffer());
        return {
          data: data as T,
          headers: response.headers,
          status: response.status,
        };
      }
      const body = await readBody(response);
      // Some API routes answer a failure with 200 and `{ success: false }`.
      const soft = softFailureMessage(body);
      if (soft) {
        throw new ImejisError(soft, {
          status: response.status,
          body,
          requestId: response.headers.get('x-request-id') ?? undefined,
        });
      }
      return {
        data: body as T,
        headers: response.headers,
        status: response.status,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
