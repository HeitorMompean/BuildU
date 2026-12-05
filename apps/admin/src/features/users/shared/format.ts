// R05-C: shared display formatting for the users/workers/jobs features.

/**
 * Formats a contract timestamp in UTC, truncating to the minute. Invalid
 * values render as an em dash rather than "Invalid Date" leaking into the UI.
 */
export function formatUtc(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return `${parsed.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
