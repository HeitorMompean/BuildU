// R07-C: validation for the media moderation form and its idempotency key.
//
// A decision is a transition on a versioned resource: the form carries the
// version it rendered, the API rejects a stale or replayed one, and this
// module refuses anything that is not an approve/reject with an auditable
// reason. The idempotency key is a hash of the decision, so retrying the same
// submission is safe while a different decision on the same version is a new
// request (and therefore a version conflict at the API).
import { createHash } from 'node:crypto';

import type { MediaModerationRequest } from './api';

export const MODERATION_DECISIONS = ['approve', 'reject'] as const;
export type ModerationDecision = (typeof MODERATION_DECISIONS)[number];

export const MIN_REASON_LENGTH = 3;
export const MAX_REASON_LENGTH = 500;

export type ModerationError =
  | 'INVALID_DECISION'
  | 'INVALID_REASON'
  | 'INVALID_VERSION'
  | 'CONFIRMATION_REQUIRED';

export type ModerationResult =
  | { readonly ok: true; readonly input: MediaModerationRequest }
  | { readonly ok: false; readonly error: ModerationError };

function read(form: FormData | Readonly<Record<string, unknown>>, key: string): string {
  if (form instanceof FormData) {
    const value = form.get(key);
    return typeof value === 'string' ? value : '';
  }
  const value = form[key];
  return typeof value === 'string' ? value : '';
}

export function isModerationDecision(value: string): value is ModerationDecision {
  return (MODERATION_DECISIONS as readonly string[]).includes(value);
}

export function parseModeration(
  form: FormData | Readonly<Record<string, unknown>>,
): ModerationResult {
  if (!read(form, 'confirm').trim()) return { ok: false, error: 'CONFIRMATION_REQUIRED' };

  const decision = read(form, 'decision').trim();
  if (!isModerationDecision(decision)) return { ok: false, error: 'INVALID_DECISION' };

  const reason = read(form, 'reason').trim();
  if (reason.length < MIN_REASON_LENGTH || reason.length > MAX_REASON_LENGTH) {
    return { ok: false, error: 'INVALID_REASON' };
  }

  const version = Number(read(form, 'version'));
  if (!Number.isInteger(version) || version < 1) return { ok: false, error: 'INVALID_VERSION' };

  return { ok: true, input: { decision, reason, version } };
}

/**
 * Stable key for one decision on one version: a repeated submission reuses it,
 * so the API's idempotency record replays the stored response. 64 hex chars
 * satisfies the contract's 16-128 character requirement.
 */
export function moderationIdempotencyKey(mediaId: string, input: MediaModerationRequest): string {
  return createHash('sha256')
    .update(`${mediaId}:${input.version}:${input.decision}:${input.reason}`)
    .digest('hex');
}
