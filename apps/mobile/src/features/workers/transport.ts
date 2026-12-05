/**
 * R07-M transport for the worker app.
 *
 * The generated `@hs/api-client` runtime client only exposes the health
 * endpoints, so worker flows use this small typed transport instead. It is
 * still driven by the generated `paths` contract types (see the feature api
 * modules) and by the documented `Idempotency-Key` header on every mutation.
 * The fetch implementation, clock and randomness are injectable so tests never
 * touch the network.
 */

export interface ApiErrorBody {
  readonly code: string;
  readonly message: string;
  readonly details?: Readonly<Record<string, string>>;
  readonly requestId?: string;
}

export class WorkerApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody | null,
  ) {
    super(body?.message ?? `Request failed with status ${status}`);
    this.name = 'WorkerApiError';
  }

  get code(): string {
    return this.body?.code ?? `HTTP_${this.status}`;
  }
}

export type TransportRequest = {
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly path: string;
  readonly body?: unknown;
  readonly idempotencyKey?: string;
};

export type Transport = <T>(request: TransportRequest) => Promise<T>;

export interface TransportConfig {
  readonly baseUrl: string;
  readonly getToken?: () => Promise<string | null>;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

function parseErrorBody(value: unknown): ApiErrorBody | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Readonly<Record<string, unknown>>;
  if (typeof record['code'] !== 'string' || typeof record['message'] !== 'string') return null;
  const body: {
    code: string;
    message: string;
    details?: Readonly<Record<string, string>>;
    requestId?: string;
  } = { code: record['code'], message: record['message'] };
  if (typeof record['requestId'] === 'string') body.requestId = record['requestId'];
  const details = record['details'];
  if (typeof details === 'object' && details !== null) {
    const safe: Record<string, string> = {};
    for (const [key, entry] of Object.entries(details)) {
      if (typeof entry === 'string') safe[key] = entry;
    }
    body.details = safe;
  }
  return body;
}

export function createTransport(config: TransportConfig): Transport {
  const base = config.baseUrl.replace(/\/+$/, '');
  const doFetch = config.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return async function request<T>(input: TransportRequest): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (input.body !== undefined) headers['Content-Type'] = 'application/json';
    if (input.idempotencyKey !== undefined) headers['Idempotency-Key'] = input.idempotencyKey;

    const token = await config.getToken?.();
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await doFetch(`${base}${input.path}`, {
        method: input.method,
        headers,
        signal: controller.signal,
        ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
      });
    } catch {
      throw new WorkerApiError(0, {
        code: 'NETWORK_UNAVAILABLE',
        message: 'The service could not be reached. Check your connection and try again.',
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 204) return undefined as T;

    const text = await response.text();
    let payload: unknown = null;
    if (text.length > 0) {
      try {
        payload = JSON.parse(text) as unknown;
      } catch {
        payload = null;
      }
    }

    if (!response.ok) {
      throw new WorkerApiError(response.status, parseErrorBody(payload));
    }
    return payload as T;
  };
}

/** Client-generated key, 16-128 chars, safe to reuse when retrying one action. */
export function newIdempotencyKey(prefix = 'r07m'): string {
  const random = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36);
  return `${prefix}-${time}-${random}-${Math.random().toString(36).slice(2, 8)}`;
}

export type FailureKind =
  | 'conflict'
  | 'expired'
  | 'forbidden'
  | 'unauthenticated'
  | 'not_found'
  | 'validation'
  | 'rate_limited'
  | 'network'
  | 'unknown';

export interface SafeFailure {
  readonly kind: FailureKind;
  readonly message: string;
  /** Transient failures may be retried with the same idempotency key. */
  readonly retryable: boolean;
}

/**
 * Maps a failure to a user-safe message. Server messages are only reused when
 * they are the deliberate ApiErrorDto shape; raw transport text is never shown.
 */
export function classifyFailure(error: unknown): SafeFailure {
  if (error instanceof WorkerApiError) {
    if (error.status === 0) {
      return { kind: 'network', message: error.message, retryable: true };
    }
    if (error.status === 409) {
      return {
        kind: 'conflict',
        message: 'This changed on another device. Refresh and try again.',
        retryable: false,
      };
    }
    if (error.status === 401) {
      return {
        kind: 'unauthenticated',
        message: 'Your session has expired. Sign in again.',
        retryable: false,
      };
    }
    if (error.status === 403) {
      return {
        kind: 'forbidden',
        message: 'Your account is not authorized for this action.',
        retryable: false,
      };
    }
    if (error.status === 404) {
      return { kind: 'not_found', message: 'That item is no longer available.', retryable: false };
    }
    if (error.status === 410) {
      return { kind: 'expired', message: 'This offer has expired.', retryable: false };
    }
    if (error.status === 422 || error.status === 400) {
      return {
        kind: 'validation',
        message: error.body?.message ?? 'Some details need correcting.',
        retryable: false,
      };
    }
    if (error.status === 429) {
      return {
        kind: 'rate_limited',
        message: 'Too many attempts. Wait a moment and try again.',
        retryable: true,
      };
    }
    if (error.status >= 500) {
      return {
        kind: 'unknown',
        message: 'The service is temporarily unavailable. Try again shortly.',
        retryable: true,
      };
    }
    return { kind: 'unknown', message: error.message, retryable: false };
  }
  return { kind: 'unknown', message: 'Something went wrong. Try again.', retryable: true };
}
