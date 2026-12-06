// R07-C: typed admin quote API, derived from the generated contract types.
//
// The shared R05-C transport only permits `/v1/admin/{users,workers,jobs}`
// paths and is outside this assignment's allowlist, so quote requests use a
// small local transport with the same error semantics: the admin token is
// attached server-side, upstream bodies are reduced to a stable code, and a
// response is never cached.
import type { paths } from '@hs/api-client';

import type { AdminApiOptions } from '../users/api';
import { AdminApiError, codeForStatus, isUuidV4 } from '../users/shared/transport';
import { quoteListQueryParams, sanitiseQuoteListFilters, type QuoteListFilters } from './filters';

export type AdminQuote =
  paths['/v1/admin/quotes/{id}']['get']['responses'][200]['content']['application/json'];
export type AdminQuotePage =
  paths['/v1/admin/quotes']['get']['responses'][200]['content']['application/json'];

const QUOTE_PATH = /^\/v1\/admin\/quotes(?:\/[0-9a-fA-F-]{36})?$/;
const SAFE_CODE = /^[A-Z][A-Z0-9_]{2,63}$/;
const DEFAULT_TIMEOUT_MS = 10_000;

interface QuoteRequest {
  readonly baseUrl: string | undefined;
  readonly token: string;
  readonly path: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly params?: Readonly<Record<string, string | undefined>>;
}

function options(api: AdminApiOptions) {
  return {
    baseUrl: api.baseUrl,
    token: api.token,
    ...(api.fetchImpl ? { fetchImpl: api.fetchImpl } : {}),
    ...(api.timeoutMs === undefined ? {} : { timeoutMs: api.timeoutMs }),
  };
}

function parseUpstreamCode(payload: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (parsed && typeof parsed === 'object' && 'code' in parsed) {
      const code = (parsed as { code?: unknown }).code;
      if (typeof code === 'string' && SAFE_CODE.test(code)) return code;
    }
  } catch {
    // Non-JSON error bodies are expected; the status mapping is the fallback.
  }
  return undefined;
}

async function requestQuoteJson<T>(request: QuoteRequest): Promise<T> {
  if (!request.baseUrl) throw new AdminApiError('API_NOT_CONFIGURED', 503);
  if (!QUOTE_PATH.test(request.path)) throw new AdminApiError('REQUEST_PATH_REJECTED', 400);

  const base = request.baseUrl.replace(/\/+$/, '');
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(request.params ?? {})) {
    if (value !== undefined && value.length > 0) search.set(key, value);
  }
  const query = search.toString();

  let target: URL;
  try {
    target = new URL(`${base}${request.path}${query ? `?${query}` : ''}`);
  } catch {
    throw new AdminApiError('API_NOT_CONFIGURED', 503);
  }

  let response: Response;
  try {
    response = await (request.fetchImpl ?? fetch)(target, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${request.token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(request.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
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
    throw new AdminApiError(parseUpstreamCode(payload) ?? codeForStatus(response.status), response.status);
  }

  try {
    return JSON.parse(payload) as T;
  } catch {
    throw new AdminApiError('UPSTREAM_INVALID', 502);
  }
}

export async function listAdminQuotes(
  filters: QuoteListFilters,
  api: AdminApiOptions,
): Promise<AdminQuotePage> {
  return requestQuoteJson<AdminQuotePage>({
    ...options(api),
    path: '/v1/admin/quotes',
    params: quoteListQueryParams(sanitiseQuoteListFilters(filters)) as Record<string, string | undefined>,
  });
}

export async function getAdminQuote(id: string, api: AdminApiOptions): Promise<AdminQuote> {
  if (!isUuidV4(id)) throw new AdminApiError('INVALID_ID', 400);
  return requestQuoteJson<AdminQuote>({
    ...options(api),
    path: `/v1/admin/quotes/${id}`,
  });
}
