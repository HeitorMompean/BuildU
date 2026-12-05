import type { Quote } from './api.js';

export const QUOTE_STATUS_LABELS: Readonly<Record<Quote['status'], string>> = {
  draft: 'Draft',
  submitted: 'Submitted',
  accepted: 'Accepted',
  rejected: 'Not selected',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
  superseded: 'Superseded',
};

const TERMINAL: readonly Quote['status'][] = [
  'accepted',
  'rejected',
  'withdrawn',
  'expired',
  'superseded',
];

export function isQuoteTerminal(status: Quote['status']): boolean {
  return TERMINAL.includes(status);
}

/** A submitted quote stops being actionable at its validity instant. */
export function isQuoteExpired(quote: Pick<Quote, 'status' | 'validUntil'>, now: number): boolean {
  if (quote.status === 'expired') return true;
  if (quote.status !== 'submitted' && quote.status !== 'draft') return false;
  return Date.parse(quote.validUntil) <= now;
}

export function quoteStatusLabel(
  quote: Pick<Quote, 'status' | 'validUntil'>,
  now: number,
): string {
  if (isQuoteExpired(quote, now) && quote.status === 'submitted') return 'Expired';
  return QUOTE_STATUS_LABELS[quote.status];
}

export function quoteExpiryLabel(validUntil: string, now: number): string {
  const target = Date.parse(validUntil);
  if (!Number.isFinite(target)) return 'No expiry recorded';
  const remaining = target - now;
  if (remaining <= 0) return 'Expired';
  const hours = Math.floor(remaining / 3_600_000);
  if (hours < 1) return `Expires in ${Math.max(1, Math.ceil(remaining / 60_000))} min`;
  if (hours < 48) return `Expires in ${hours} h`;
  return `Expires in ${Math.floor(hours / 24)} days`;
}

export function quoteHistoryLabel(
  quote: Pick<Quote, 'createdAt' | 'submittedAt' | 'decidedAt'>,
): string {
  const parts: string[] = [`Created ${shortDate(quote.createdAt)}`];
  if (quote.submittedAt) parts.push(`submitted ${shortDate(String(quote.submittedAt))}`);
  if (quote.decidedAt) parts.push(`decided ${shortDate(String(quote.decidedAt))}`);
  return parts.join(' · ');
}

function shortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
