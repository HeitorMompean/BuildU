/**
 * Idempotency keys for the two side-effecting job routes.
 *
 * A key is generated per payload, kept across retries, and discarded only
 * after a success or a definitive (non-retryable) failure. Re-sending the same
 * key with the same body makes `POST /v1/jobs` safe to retry.
 */
const HEX = '0123456789abcdef';

export function createIdempotencyKey(random: () => number = Math.random): string {
  let key = '';
  for (let index = 0; index < 32; index += 1) {
    key += HEX[Math.floor(random() * 16) % 16];
  }
  return key;
}

export type BeginSubmission =
  | { readonly started: true; readonly key: string }
  | { readonly started: false; readonly reason: 'in-flight' };

/**
 * Blocks duplicate submits while a request is in flight and reuses the key for
 * retries of the same payload. A changed payload gets a fresh key, because the
 * API rejects a reused key with a different body (409).
 */
export class SubmissionGuard {
  #inFlight = false;
  #key: string | null = null;
  #fingerprint: string | null = null;

  constructor(private readonly keyFactory: () => string = createIdempotencyKey) {}

  tryBegin(fingerprint: string): BeginSubmission {
    if (this.#inFlight) return { started: false, reason: 'in-flight' };
    if (this.#key === null || this.#fingerprint !== fingerprint) {
      this.#key = this.keyFactory();
      this.#fingerprint = fingerprint;
    }
    this.#inFlight = true;
    return { started: true, key: this.#key };
  }

  get inFlight(): boolean {
    return this.#inFlight;
  }

  /** Completed successfully: the next submission is a new operation. */
  succeed(): void {
    this.#inFlight = false;
    this.#key = null;
    this.#fingerprint = null;
  }

  /** Transport/5xx: keep the key so a retry is deduplicated server-side. */
  retry(): void {
    this.#inFlight = false;
  }

  /** The draft changed (or the API answered 409): the next key must be new. */
  reset(): void {
    this.#inFlight = false;
    this.#key = null;
    this.#fingerprint = null;
  }
}

/** Stable fingerprint of the payload; key order never matters. */
export function fingerprint(payload: unknown): string {
  return JSON.stringify(payload, (_key, value: unknown) => {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
          left.localeCompare(right),
        ),
      );
    }
    return value;
  });
}
