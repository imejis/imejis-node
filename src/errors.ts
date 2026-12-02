/**
 * Errors the SDK throws. Every failure from imejis is an `ImejisError` (or a
 * subclass), so one `instanceof` check catches them all; the subclasses let a
 * caller handle the common cases (bad key, missing design, quota) by type.
 */
import { describeApiFailure } from './core';

export interface ImejisErrorOptions {
  status?: number;
  body?: unknown;
  requestId?: string;
  cause?: unknown;
}

export class ImejisError extends Error {
  /** HTTP status, when the error came from a response. */
  readonly status?: number;
  /** The parsed response body, when there was one. */
  readonly body?: unknown;
  /** `x-request-id` from the response, for support requests. */
  readonly requestId?: string;

  constructor(message: string, options: ImejisErrorOptions = {}) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.status = options.status;
    this.body = options.body;
    this.requestId = options.requestId;
  }
}

/** 400: imejis rejected the request (an invalid bulk body, a bad parameter). */
export class BadRequestError extends ImejisError {}
/** 401: the API key or access token is missing, wrong or expired. */
export class AuthenticationError extends ImejisError {}
/** 403: the credentials work but cannot use this resource. */
export class PermissionDeniedError extends ImejisError {}
/** 404: no such design (or it belongs to another workspace). */
export class NotFoundError extends ImejisError {}
/** 410: the design was made in the retired editor and must be rebuilt. */
export class GoneError extends ImejisError {}
/** 429: the workspace's render quota is used up, or too many requests. */
export class RateLimitError extends ImejisError {}
/** 5xx: imejis failed. Safe to retry; the SDK already did. */
export class InternalServerError extends ImejisError {}
/** The request never got a response (DNS, TLS, connection reset). */
export class ConnectionError extends ImejisError {}
/** The request took longer than `timeout`. */
export class TimeoutError extends ConnectionError {}
/** The SDK was used wrongly (no credentials, a missing argument). */
export class ImejisConfigError extends ImejisError {}

function messageFrom(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const b = body as Record<string, unknown>;
  const m = b.message ?? b.error_description ?? b.error;
  return typeof m === 'string' && m ? m : undefined;
}

/** Build the right error for a failed response. */
export function errorFromResponse(
  status: number,
  body: unknown,
  requestId?: string,
): ImejisError {
  const failure = describeApiFailure(status, body);
  const detail = messageFrom(body);
  const opts = { status, body, requestId };
  switch (status) {
    case 400:
      return new BadRequestError(detail ?? failure.message, opts);
    case 401:
      return new AuthenticationError(
        detail && detail !== 'Unauthorized'
          ? detail
          : 'imejis rejected the credentials. Check the API key or access token.',
        opts,
      );
    case 403:
      return new PermissionDeniedError(failure.message, opts);
    case 404:
      return new NotFoundError(failure.message, opts);
    case 410:
      return new GoneError(failure.message, opts);
    case 429:
      return new RateLimitError(failure.message, opts);
    default:
      return status >= 500
        ? new InternalServerError(detail ?? failure.message, opts)
        : new ImejisError(failure.message, opts);
  }
}
