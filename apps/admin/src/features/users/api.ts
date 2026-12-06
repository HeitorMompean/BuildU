// R05-C: typed admin user API, derived from the generated contract types.
import type { paths } from '@hs/api-client';

import { sanitiseUserListFilters, type UserListFilters } from './filters';
import { AdminApiError, isUuidV4, requestJson, type FetchLike } from './shared/transport';

export type AdminUser =
  paths['/v1/admin/users/{id}']['get']['responses'][200]['content']['application/json'];
export type AdminUserPage =
  paths['/v1/admin/users']['get']['responses'][200]['content']['application/json'];
export type UpdateAdminUserRequest = NonNullable<
  paths['/v1/admin/users/{id}']['patch']['requestBody']
>['content']['application/json'];

export interface AdminApiOptions {
  /** `API_BASE_URL`; undefined means the admin service has no backend configured. */
  readonly baseUrl: string | undefined;
  /** Admin access token from the sealed server-side session. */
  readonly token: string;
  readonly fetchImpl?: FetchLike;
  readonly timeoutMs?: number;
}

export type { AdminApiError } from './shared/transport';

function options(options: AdminApiOptions): {
  baseUrl: string | undefined;
  token: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
} {
  return {
    baseUrl: options.baseUrl,
    token: options.token,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  };
}

function userId(id: string): string {
  if (!isUuidV4(id)) throw new AdminApiError('INVALID_ID', 400);
  return id;
}

/** First page of accounts; filters are re-validated here, not trusted. */
export async function listAdminUsers(
  query: UserListFilters,
  api: AdminApiOptions,
): Promise<AdminUserPage> {
  const filters = sanitiseUserListFilters(query);
  return requestJson<AdminUserPage>({
    ...options(api),
    path: '/v1/admin/users',
    params: {
      status: filters.status,
      query: filters.query,
      cursor: filters.cursor,
    },
  });
}

export async function getAdminUser(id: string, api: AdminApiOptions): Promise<AdminUser> {
  return requestJson<AdminUser>({
    ...options(api),
    path: `/v1/admin/users/${userId(id)}`,
  });
}

/**
 * Suspends or reinstates an account. The version is the one rendered with the
 * form, so a stale or duplicated submission is rejected upstream (409) rather
 * than applied twice.
 */
export async function updateAdminUserStatus(
  id: string,
  input: UpdateAdminUserRequest,
  api: AdminApiOptions,
): Promise<AdminUser> {
  return requestJson<AdminUser>({
    ...options(api),
    path: `/v1/admin/users/${userId(id)}`,
    method: 'PATCH',
    body: input,
  });
}
