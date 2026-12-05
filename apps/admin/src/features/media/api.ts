// R07-C: typed admin media API, derived from the generated contract types.
//
// Moderation is a versioned, idempotent mutation: the contract requires an
// `Idempotency-Key` header, so a retry of the same decision cannot act twice.
// The key is derived from the decision itself (see `moderation.ts`) and is
// never logged.
import type { paths } from '@hs/api-client';

import type { AdminApiOptions } from '../users/api';
import { AdminApiError, codeForStatus, isUuidV4 } from '../users/shared/transport';
import { mediaListQueryParams, sanitiseMediaListFilters, type MediaListFilters } from './filters';

export type MediaAsset =
  paths['/v1/admin/media']['get']['responses'][200]['content']['application/json']['items'][number];
export type AdminMediaPage =
  paths['/v1/admin/media']['get']['responses'][200]['content']['application/json'];
export type MediaModerationRequest =
  paths['/v1/admin/media/{id}/moderation']['post']['requestBody']['content']['application/json'];

const MEDIA_PATH = /^\/v1\/admin\/media(?:\/[0-9a-fA-F-]{36}(?:\/moderation)?)?$/;
const SAFE_CODE = /^[A-Z][A-Z0-9_]{2,63}$/;
const DEFAULT_TIMEOUT_MS = 10_000;

interface MediaRequest {
  readonly baseUrl: string | undefined;
  readonly token: string;
  readonly path: string;
  readonly method?: 'GET' | 'POST';
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly params?: Readonly<Record<string, string | undefined>>;
  readonly body?: unknown;
  readonly idempotencyKey?: string;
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
    // Non-JSON error bodies are expected; fall back to the status mapping.
  }
  return undefined;
}

async function requestMediaJson<T>(request: MediaRequest): Promise<T> {
  if (!request.baseUrl) throw new AdminApiError('API_NOT_CONFIGURED', 503);
  if (!MEDIA_PATH.test(request.path)) throw new AdminApiError('REQUEST_PATH_REJECTED', 400);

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

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${request.token}`,
  };
  if (request.body !== undefined) headers['Content-Type'] = 'application/json';
  if (request.idempotencyKey) headers['Idempotency-Key'] = request.idempotencyKey;

  let response: Response;
  try {
    response = await (request.fetchImpl ?? fetch)(target, {
      method: request.method ?? 'GET',
      headers,
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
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

export async function listAdminMedia(
  filters: MediaListFilters,
  api: AdminApiOptions,
): Promise<AdminMediaPage> {
  return requestMediaJson<AdminMediaPage>({
    ...options(api),
    path: '/v1/admin/media',
    params: mediaListQueryParams(sanitiseMediaListFilters(filters)) as Record<string, string | undefined>,
  });
}

/**
 * Records an operator moderation decision. The version guard turns a repeated
 * or stale submission into a 409 instead of a second transition.
 */
export async function moderateMedia(
  id: string,
  input: MediaModerationRequest,
  api: AdminApiOptions & { readonly idempotencyKey: string },
): Promise<MediaAsset> {
  if (!isUuidV4(id)) throw new AdminApiError('INVALID_ID', 400);
  return requestMediaJson<MediaAsset>({
    ...options(api),
    path: `/v1/admin/media/${id}/moderation`,
    method: 'POST',
    body: input,
    idempotencyKey: api.idempotencyKey,
  });
}
