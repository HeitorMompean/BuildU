// R05-C: safe parsing and serialisation of the job list filters.
import { isUuidV4, type QueryValue } from '../users/shared/transport';
import type { SearchParams } from '../users/filters';

export const JOB_STATUSES = [
  'draft',
  'open',
  'matching',
  'awaiting_quote_selection',
  'booked',
  'closed',
  'cancelled',
  'expired',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export interface JobListFilters {
  readonly status?: JobStatus;
  readonly customerId?: string;
  readonly query?: string;
  readonly cursor?: string;
}

function first(raw: SearchParams, key: string): string | undefined {
  const value = raw[key];
  return Array.isArray(value) ? value[0] : value;
}

export function isJobStatus(value: string): value is JobStatus {
  return (JOB_STATUSES as readonly string[]).includes(value);
}

/** Re-checks an already-typed filter set; the API module never trusts a caller. */
export function sanitiseJobListFilters(filters: JobListFilters): JobListFilters {
  return {
    ...(filters.status && isJobStatus(filters.status) ? { status: filters.status } : {}),
    ...(filters.customerId && isUuidV4(filters.customerId)
      ? { customerId: filters.customerId }
      : {}),
    ...(filters.query && filters.query.length <= 120 ? { query: filters.query } : {}),
    ...(filters.cursor && filters.cursor.length <= 512 ? { cursor: filters.cursor } : {}),
  };
}

export function parseJobListFilters(raw: SearchParams = {}): JobListFilters {
  const status = first(raw, 'status')?.trim();
  const customerId = first(raw, 'customerId')?.trim();
  const query = first(raw, 'query')?.trim();
  const cursor = first(raw, 'cursor');

  return sanitiseJobListFilters({
    ...(status ? { status: status as JobStatus } : {}),
    ...(customerId ? { customerId } : {}),
    ...(query ? { query } : {}),
    ...(cursor ? { cursor } : {}),
  });
}

export function jobListQueryParams(filters: JobListFilters): Record<string, QueryValue> {
  return {
    status: filters.status,
    customerId: filters.customerId,
    query: filters.query,
    cursor: filters.cursor,
  };
}

export function jobListHref(filters: JobListFilters, cursor?: string): string {
  const search = new URLSearchParams();
  if (filters.status) search.set('status', filters.status);
  if (filters.customerId) search.set('customerId', filters.customerId);
  if (filters.query) search.set('query', filters.query);
  if (cursor) search.set('cursor', cursor);
  const serialised = search.toString();
  return serialised ? `/jobs?${serialised}` : '/jobs';
}
