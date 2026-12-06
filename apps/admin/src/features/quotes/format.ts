// R07-C: tolerant display helpers for contract fields.
//
// The generated contract types render nullable timestamps as
// `Record<string, never>`, so every timestamp is narrowed here before use.
// A malformed value renders as an em dash rather than "Invalid Date".
export function asIsoOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function formatUtc(value: unknown): string {
  const iso = asIsoOrNull(value);
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return `${parsed.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
