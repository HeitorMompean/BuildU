import { env } from '../../config/env.js';
import { tokenStore } from '../../auth/storage.js';

/**
 * Shared JSON transport for the customer feature modules.
 *
 * `@hs/api-client` currently ships only the generated `paths` types and a
 * health-only client, so the job/catalog operations are typed here from those
 * `paths`. Extending the generated client itself needs the CONTRACTS lease.
 */
export interface HttpDeps {
  readonly baseUrl: string;
  readonly getToken: () => Promise<string | null>;
  /** Injected in tests; defaults to the global fetch. */
  readonly fetchImpl?: typeof fetch;
}

export const DEFAULT_HTTP_DEPS: HttpDeps = {
  baseUrl: env.apiUrl,
  getToken: async () => tokenStore.read()?.accessToken ?? null,
};

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface JsonRequest {
  readonly method: HttpMethod;
  readonly body?: unknown;
  readonly query?: Readonly<Record<string, string | number | undefined>>;
  readonly idempotencyKey?: string;
}

/**
 * Stable failure shape for the UI. `status` 0 means the request never reached
 * the API (offline, DNS, or an aborted connection).
 */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly requestId: string | null,
    readonly details: Readonly<Record<string, string>> | null,
    readonly retryable: boolean,
  ) {
    super(code);
    this.name = 'ApiRequestError';
  }
}

export function isRetryableStatus(status: number): boolean {
  return status === 0 || status === 429 || status >= 500;
}

function parseErrorPayload(status: number, payload: unknown): ApiRequestError {
  const record = typeof payload === 'object' && payload !== null
    ? (payload as Record<string, unknown>)
    : {};
  const code = typeof record['code'] === 'string' ? record['code'] : `HTTP_${status}`;
  const requestId = typeof record['requestId'] === 'string' ? record['requestId'] : null;
  const rawDetails = record['details'];
  const details = typeof rawDetails === 'object' && rawDetails !== null
    ? Object.fromEntries(
        Object.entries(rawDetails as Record<string, unknown>).map(([key, value]) => [key, String(value)]),
      )
    : null;
  return new ApiRequestError(status, code, requestId, details, isRetryableStatus(status));
}

/**
 * Built by string concatenation: React Native's `URL` polyfill does not
 * implement `searchParams` consistently across platforms.
 */
function buildUrl(baseUrl: string, path: string, query: JsonRequest['query']): string {
  const pairs: string[] = [];
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) {
      pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  }
  const base = `${baseUrl.replace(/\/$/, '')}${path}`;
  return pairs.length === 0 ? base : `${base}?${pairs.join('&')}`;
}

export async function requestJson<T>(
  deps: HttpDeps,
  path: string,
  request: JsonRequest,
): Promise<T> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (request.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = await deps.getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (request.idempotencyKey) headers['Idempotency-Key'] = request.idempotencyKey;

  let response: Response;
  try {
    response = await fetchImpl(buildUrl(deps.baseUrl, path, request.query), {
      method: request.method,
      headers,
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
    });
  } catch {
    throw new ApiRequestError(0, 'NETWORK_UNAVAILABLE', null, null, true);
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text.length > 0) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
  }
  if (!response.ok) throw parseErrorPayload(response.status, payload);
  return payload as T;
}
