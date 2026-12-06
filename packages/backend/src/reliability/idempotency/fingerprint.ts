import { createHash } from 'node:crypto';

/**
 * JSON with object keys sorted at every level, so two requests that differ
 * only in property order share a fingerprint. Undefined values are omitted, the
 * same way JSON serialization drops them.
 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) sorted[key] = sortValue(entry);
    }
    return sorted;
  }
  return value;
}

/** SHA-256 hex of the stable payload. A different payload is a conflict. */
export function requestFingerprint(payload: unknown): string {
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}
