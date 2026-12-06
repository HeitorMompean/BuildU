// R07-C: display labels for quote states, including terminal states an
// operator needs to distinguish from a live quote.
import type { QuoteStatus } from './filters';

export const QUOTE_STATUS_LABELS: Readonly<Record<QuoteStatus, string>> = {
  draft: 'Draft',
  submitted: 'Submitted',
  accepted: 'Accepted',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
  superseded: 'Superseded',
};

export function quoteStatusLabel(status: string): string {
  return QUOTE_STATUS_LABELS[status as QuoteStatus] ?? 'Unknown';
}

/** States that can no longer become the accepted quote for a job. */
export function isTerminalQuoteStatus(status: string): boolean {
  return status === 'rejected' || status === 'withdrawn' || status === 'expired' || status === 'superseded';
}
