// R05-C: safe parsing and serialisation of the user list filters.
//
// Everything here treats the URL as untrusted input: an unknown status, an
// over-long query, or an oversized cursor is dropped instead of being
// forwarded to the API, so a link cannot smuggle arbitrary parameters.

export const USER_STATUSES = ['active', 'suspended', 'deletion_requested'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Statuses an admin may set from this UI: suspend or reinstate only. */
export const USER_STATUS_ACTIONS = ['active', 'suspended'] as const;
export type UserStatusAction = (typeof USER_STATUS_ACTIONS)[number];

export interface UserListFilters {
  readonly status?: UserStatus;
  readonly query?: string;
  readonly cursor?: string;
}

export type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

function first(raw: SearchParams, key: string): string | undefined {
  const value = raw[key];
  return Array.isArray(value) ? value[0] : value;
}

export function isUserStatus(value: string): value is UserStatus {
  return (USER_STATUSES as readonly string[]).includes(value);
}

/** Re-checks an already-typed filter set; the API module never trusts a caller. */
export function sanitiseUserListFilters(filters: UserListFilters): UserListFilters {
  return {
    ...(filters.status && isUserStatus(filters.status) ? { status: filters.status } : {}),
    ...(filters.query && filters.query.length <= 120 ? { query: filters.query } : {}),
    ...(filters.cursor && filters.cursor.length <= 512 ? { cursor: filters.cursor } : {}),
  };
}

export function parseUserListFilters(raw: SearchParams = {}): UserListFilters {
  const status = first(raw, 'status')?.trim();
  const query = first(raw, 'query')?.trim();
  const cursor = first(raw, 'cursor');

  return sanitiseUserListFilters({
    ...(status ? { status: status as UserStatus } : {}),
    ...(query ? { query } : {}),
    ...(cursor ? { cursor } : {}),
  });
}

export function userListHref(filters: UserListFilters, cursor?: string): string {
  const search = new URLSearchParams();
  if (filters.status) search.set('status', filters.status);
  if (filters.query) search.set('query', filters.query);
  if (cursor) search.set('cursor', cursor);
  const serialised = search.toString();
  return serialised ? `/users?${serialised}` : '/users';
}
