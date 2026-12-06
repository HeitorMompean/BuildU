// R07-C: safe parsing and serialisation of the admin media queue filters.
import { isUuidV4, type QueryValue } from '../users/shared/transport';
import type { SearchParams } from '../users/filters';

export const MEDIA_STATUSES = ['quarantine', 'processing', 'ready', 'rejected', 'deleted'] as const;
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

export const MEDIA_PURPOSES = ['job_photo', 'worker_document', 'dispute_evidence'] as const;
export type MediaPurpose = (typeof MEDIA_PURPOSES)[number];

export interface MediaListFilters {
  readonly status?: MediaStatus;
  readonly purpose?: MediaPurpose;
  readonly cursor?: string;
  readonly limit?: number;
}

function first(raw: SearchParams, key: string): string | undefined {
  const value = raw[key];
  return Array.isArray(value) ? value[0] : value;
}

export function isMediaStatus(value: string): value is MediaStatus {
  return (MEDIA_STATUSES as readonly string[]).includes(value);
}

export function isMediaPurpose(value: string): value is MediaPurpose {
  return (MEDIA_PURPOSES as readonly string[]).includes(value);
}

export function sanitiseMediaListFilters(filters: MediaListFilters): MediaListFilters {
  const limit =
    typeof filters.limit === 'number' && Number.isInteger(filters.limit) && filters.limit >= 1 && filters.limit <= 100
      ? filters.limit
      : undefined;
  return {
    ...(filters.status && isMediaStatus(filters.status) ? { status: filters.status } : {}),
    ...(filters.purpose && isMediaPurpose(filters.purpose) ? { purpose: filters.purpose } : {}),
    ...(filters.cursor && filters.cursor.length <= 512 ? { cursor: filters.cursor } : {}),
    ...(limit === undefined ? {} : { limit }),
  };
}

export function parseMediaListFilters(raw: SearchParams = {}): MediaListFilters {
  const status = first(raw, 'status')?.trim();
  const purpose = first(raw, 'purpose')?.trim();
  const cursor = first(raw, 'cursor');

  return sanitiseMediaListFilters({
    ...(status ? { status: status as MediaStatus } : {}),
    ...(purpose ? { purpose: purpose as MediaPurpose } : {}),
    ...(cursor ? { cursor } : {}),
  });
}

export function mediaListQueryParams(filters: MediaListFilters): Record<string, QueryValue> {
  return {
    status: filters.status,
    purpose: filters.purpose,
    cursor: filters.cursor,
    limit: filters.limit,
  };
}

export function mediaListHref(filters: MediaListFilters, cursor?: string): string {
  const search = new URLSearchParams();
  if (filters.status) search.set('status', filters.status);
  if (filters.purpose) search.set('purpose', filters.purpose);
  if (cursor) search.set('cursor', cursor);
  const serialised = search.toString();
  return serialised ? `/media?${serialised}` : '/media';
}

/** Media ids are UUIDv4 in every contract; anything else never reaches a URL. */
export function isMediaId(value: string): boolean {
  return isUuidV4(value);
}
