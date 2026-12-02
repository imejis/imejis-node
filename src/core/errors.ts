// GENERATED: copied from integrations/core/src in the imejis monorepo when
// this repo was exported. Edit it there, not here.

/**
 * One wording for API failures across every platform, so a user sees the same
 * reason in Zapier, Make or n8n. The API answers failures as
 * `{ error: true, message }` (and 429 adds quota detail).
 */

export interface ApiFailure {
  status: number;
  /** Safe to show the end user. */
  message: string;
  /** Re-authenticating would fix it. */
  authProblem: boolean;
  /** Worth retrying later. */
  retryable: boolean;
}

function serverMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const b = body as Record<string, unknown>;
  const m = b.message ?? b.error_description ?? b.error;
  return typeof m === 'string' && m ? m : undefined;
}

export function describeApiFailure(status: number, body?: unknown): ApiFailure {
  const detail = serverMessage(body);
  switch (status) {
    case 401:
      return {
        status,
        message:
          'imejis rejected the connection. Reconnect your imejis account and try again.',
        authProblem: true,
        retryable: false,
      };
    case 403:
      return {
        status,
        message:
          detail ??
          'This imejis account cannot use that design. Check it belongs to the connected workspace.',
        authProblem: false,
        retryable: false,
      };
    case 404:
      return {
        status,
        message:
          'That design was not found. It may have been deleted, or it belongs to another account.',
        authProblem: false,
        retryable: false,
      };
    case 410:
      return {
        status,
        message:
          'That design was made in the retired imejis editor. Open it in imejis to rebuild it, then pick it again here.',
        authProblem: false,
        retryable: false,
      };
    case 429:
      return {
        status,
        message:
          detail ??
          'The imejis render quota for this workspace is used up. Upgrade the plan or wait for the quota to reset.',
        authProblem: false,
        retryable: true,
      };
    default:
      if (status >= 500) {
        return {
          status,
          message:
            'imejis had a problem rendering this design. Try again shortly.',
          authProblem: false,
          retryable: true,
        };
      }
      return {
        status,
        message: detail ?? `imejis answered with status ${status}.`,
        authProblem: false,
        retryable: false,
      };
  }
}

/**
 * Some API routes answer a soft failure with 200 and `{ success: false, message }`
 * (the email-verification gate does). Treat those as failures too.
 */
export function softFailureMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return undefined;
  const b = body as Record<string, unknown>;
  if (b.success === false || b.error === true) {
    return serverMessage(body) ?? 'imejis could not complete the request.';
  }
  return undefined;
}
