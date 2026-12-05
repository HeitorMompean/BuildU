// R05-C: one server-side transport for the users, workers, and jobs admin
// features. It deliberately lives inside the R05-C allowlist: the central
// server helpers in `apps/admin/src/server/**` are read-only for this
// assignment (only the BFF route list may change there), so the resource
// features share their HTTP layer here until a later round can relocate it.
//
// Invariants enforced below:
// - only `/v1/admin/{users,workers,jobs}[/<segment>]` paths are requested;
// - the admin access token is attached server-side and never logged;
// - upstream error bodies are reduced to a stable code, never surfaced;
// - responses are never cached, so a resolved admin decision is not stale.

export type FetchLike = typeof fetch;

export interface TransportOptions {
  /** Backend base URL; undefined when the admin service is not configured. */
  readonly baseUrl: string | undefined;
  /** Admin access token from the sealed server-side session. */
  readonly token: string;
  readonly fetchImpl?: FetchLike;
  readonly timeoutMs?: number;
}

export type QueryValue = string | number | undefined;

export type HttpMethod = 'GET' | 'POST' | 'PATCH';

export interface TransportRequest extends TransportOptions {
  readonly path: string;
  readonly method?: HttpMethod;
  readonly params?: Readonly<Record<string, QueryValue>>;
  readonly body?: unknown;
}

const DEFAULT_TIMEOUT_MS = 10_000;

/** Only the admin resource routes this assignment owns may be requested. */
const ADMIN_RESOURCE_PATH = /^\/v1\/admin\/(?:users|workers|jobs)(?:\/[A-Za-z0-9-]+)*$/;

const SAFE_CODE = /^[A-Z][A-Z0-9_]{2,63}$/;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class AdminApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
    this.name = 'AdminApiError';
  }
}

export function isUuidV4(value: string): boolean {
  return UUID_V4.test(value);
}

/** Stable client-facing code for an upstream status, with no upstream text. */
export function codeForStatus(status: number): string {
  if (status === 400 || status === 422) return 'INVALID_REQUEST';
  if (status === 401) return 'UNAUTHENTICATED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'VERSION_CONFLICT';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'UPSTREAM_UNAVAILABLE';
  return 'REQUEST_FAILED';
}

/**
 * Serialises only the values the caller explicitly passes. `undefined` and
 * empty strings are dropped so a blank filter never narrows a query by
 * accident, and everything is URL-encoded by URLSearchParams.
 */
export function buildQuery(params: Readonly<Record<string, QueryValue>> = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    const text = String(value);
    if (text.length === 0) continue;
    search.set(key, text);
  }
  const serialised = search.toString();
  return serialised ? `?${serialised}` : '';
}

function parseUpstreamCode(payload: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (parsed && typeof parsed === 'object' && 'code' in parsed) {
      const code = (parsed as { code?: unknown }).code;
      if (typeof code === 'string' && SAFE_CODE.test(code)) return code;
    }
  } catch {
    // A non-JSON error body is expected sometimes; fall back to the status.
  }
  return undefined;
}

/** A stable, renderable code for any failure from this layer. */
export function errorCode(error: unknown): string {
  return error instanceof AdminApiError ? error.code : 'UNEXPECTED_ERROR';
}

/**
 * Performs one authenticated admin API request and returns the parsed body.
 * Every failure is an `AdminApiError` carrying a stable code that is safe to
 * render; the upstream message/body is intentionally discarded.
 */
export async function requestJson<T>(request: TransportRequest): Promise<T> {
  const method = request.method ?? 'GET';
  if (!request.baseUrl) throw new AdminApiError('API_NOT_CONFIGURED', 503);
  if (!ADMIN_RESOURCE_PATH.test(request.path)) {
    throw new AdminApiError('REQUEST_PATH_REJECTED', 400);
  }

  const base = request.baseUrl.replace(/\/+$/, '');
  let target: URL;
  try {
    target = new URL(`${base}${request.path}${buildQuery(request.params)}`);
  } catch {
    throw new AdminApiError('API_NOT_CONFIGURED', 503);
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${request.token}`,
  };
  if (request.body !== undefined) headers['Content-Type'] = 'application/json';

  const init: RequestInit = {
    method,
    headers,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(request.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  };
  if (request.body !== undefined) init.body = JSON.stringify(request.body);

  let response: Response;
  try {
    response = await (request.fetchImpl ?? fetch)(target, init);
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new AdminApiError('UPSTREAM_TIMEOUT', 504);
    }
    throw new AdminApiError('UPSTREAM_UNAVAILABLE', 503);
  }

  let payload: string;
  try {
    payload = await response.text();
  } catch {
    throw new AdminApiError('UPSTREAM_UNAVAILABLE', 502);
  }

  if (!response.ok) {
    throw new AdminApiError(
      parseUpstreamCode(payload) ?? codeForStatus(response.status),
      response.status,
    );
  }

  try {
    return JSON.parse(payload) as T;
  } catch {
    throw new AdminApiError('UPSTREAM_INVALID', 502);
  }
}
