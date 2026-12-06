// R05-C: safe parsing and serialisation of the worker list filters.
import type { SearchParams } from '../users/filters';

export const VERIFICATION_STATUSES = [
  'unsubmitted',
  'pending',
  'verified',
  'rejected',
  'suspended',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export interface WorkerListFilters {
  readonly verificationStatus?: VerificationStatus;
  readonly query?: string;
  readonly cursor?: string;
}

function first(raw: SearchParams, key: string): string | undefined {
  const value = raw[key];
  return Array.isArray(value) ? value[0] : value;
}

export function isVerificationStatus(value: string): value is VerificationStatus {
  return (VERIFICATION_STATUSES as readonly string[]).includes(value);
}

/** Re-checks an already-typed filter set; the API module never trusts a caller. */
export function sanitiseWorkerListFilters(filters: WorkerListFilters): WorkerListFilters {
  return {
    ...(filters.verificationStatus && isVerificationStatus(filters.verificationStatus)
      ? { verificationStatus: filters.verificationStatus }
      : {}),
    ...(filters.query && filters.query.length <= 120 ? { query: filters.query } : {}),
    ...(filters.cursor && filters.cursor.length <= 512 ? { cursor: filters.cursor } : {}),
  };
}

export function parseWorkerListFilters(raw: SearchParams = {}): WorkerListFilters {
  const verificationStatus = first(raw, 'verificationStatus')?.trim();
  const query = first(raw, 'query')?.trim();
  const cursor = first(raw, 'cursor');

  return sanitiseWorkerListFilters({
    ...(verificationStatus ? { verificationStatus: verificationStatus as VerificationStatus } : {}),
    ...(query ? { query } : {}),
    ...(cursor ? { cursor } : {}),
  });
}

export function workerListHref(filters: WorkerListFilters, cursor?: string): string {
  const search = new URLSearchParams();
  if (filters.verificationStatus) search.set('verificationStatus', filters.verificationStatus);
  if (filters.query) search.set('query', filters.query);
  if (cursor) search.set('cursor', cursor);
  const serialised = search.toString();
  return serialised ? `/workers?${serialised}` : '/workers';
}
