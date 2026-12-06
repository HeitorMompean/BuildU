// R07-C: safe parsing and serialisation of the admin quote list filters.
// The statuses mirror the contract enum exactly; anything else is dropped
// rather than forwarded to the API.
import { isUuidV4, type QueryValue } from '../users/shared/transport';
import type { SearchParams } from '../users/filters';

export const QUOTE_STATUSES = [
  'draft',
  'submitted',
  'accepted',
  'rejected',
  'withdrawn',
  'expired',
  'superseded',
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export interface QuoteListFilters {
  readonly status?: QuoteStatus;
  readonly jobId?: string;
  readonly cursor?: string;
}

function first(raw: SearchParams, key: string): string | undefined {
  const value = raw[key];
  return Array.isArray(value) ? value[0] : value;
}

export function isQuoteStatus(value: string): value is QuoteStatus {
  return (QUOTE_STATUSES as readonly string[]).includes(value);
}

/** Re-checks an already-typed filter set; the API module never trusts a caller. */
export function sanitiseQuoteListFilters(filters: QuoteListFilters): QuoteListFilters {
  return {
    ...(filters.status && isQuoteStatus(filters.status) ? { status: filters.status } : {}),
    ...(filters.jobId && isUuidV4(filters.jobId) ? { jobId: filters.jobId } : {}),
    ...(filters.cursor && filters.cursor.length <= 512 ? { cursor: filters.cursor } : {}),
  };
}

export function parseQuoteListFilters(raw: SearchParams = {}): QuoteListFilters {
  const status = first(raw, 'status')?.trim();
  const jobId = first(raw, 'jobId')?.trim();
  const cursor = first(raw, 'cursor');

  return sanitiseQuoteListFilters({
    ...(status ? { status: status as QuoteStatus } : {}),
    ...(jobId ? { jobId } : {}),
    ...(cursor ? { cursor } : {}),
  });
}

export function quoteListQueryParams(filters: QuoteListFilters): Record<string, QueryValue> {
  return {
    status: filters.status,
    jobId: filters.jobId,
    cursor: filters.cursor,
  };
}

export function quoteListHref(filters: QuoteListFilters, cursor?: string): string {
  const search = new URLSearchParams();
  if (filters.status) search.set('status', filters.status);
  if (filters.jobId) search.set('jobId', filters.jobId);
  if (cursor) search.set('cursor', cursor);
  const serialised = search.toString();
  return serialised ? `/quotes?${serialised}` : '/quotes';
}
