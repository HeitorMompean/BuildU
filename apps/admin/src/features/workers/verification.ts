// R05-C: validation for the worker verification decision form.
//
// A decision is a transition on a versioned resource: the form carries the
// version it rendered, the API rejects a stale or replayed one, and this
// module refuses anything that is not one of the three documented decisions.
import type { WorkerVerificationRequest } from './api';

export const VERIFICATION_DECISIONS = ['verify', 'reject', 'suspend'] as const;
export type VerificationDecision = (typeof VERIFICATION_DECISIONS)[number];

export const MIN_REASON_LENGTH = 3;
export const MAX_REASON_LENGTH = 500;

export const DECISION_LABELS: Readonly<Record<VerificationDecision, string>> = {
  verify: 'Verify worker',
  reject: 'Reject application',
  suspend: 'Suspend worker',
};

export type VerificationError =
  | 'INVALID_DECISION'
  | 'INVALID_REASON'
  | 'INVALID_VERSION'
  | 'CONFIRMATION_REQUIRED';

export type VerificationResult =
  | { readonly ok: true; readonly input: WorkerVerificationRequest }
  | { readonly ok: false; readonly error: VerificationError };

function read(form: FormData | Readonly<Record<string, unknown>>, key: string): string {
  if (form instanceof FormData) {
    const value = form.get(key);
    return typeof value === 'string' ? value : '';
  }
  const value = form[key];
  return typeof value === 'string' ? value : '';
}

export function isVerificationDecision(value: string): value is VerificationDecision {
  return (VERIFICATION_DECISIONS as readonly string[]).includes(value);
}

export function parseVerificationDecision(
  form: FormData | Readonly<Record<string, unknown>>,
): VerificationResult {
  if (!read(form, 'confirm').trim()) return { ok: false, error: 'CONFIRMATION_REQUIRED' };

  const decision = read(form, 'decision').trim();
  if (!isVerificationDecision(decision)) return { ok: false, error: 'INVALID_DECISION' };

  const reason = read(form, 'reason').trim();
  if (reason.length < MIN_REASON_LENGTH || reason.length > MAX_REASON_LENGTH) {
    return { ok: false, error: 'INVALID_REASON' };
  }

  const version = Number(read(form, 'version'));
  if (!Number.isInteger(version) || version < 1) return { ok: false, error: 'INVALID_VERSION' };

  return { ok: true, input: { decision, reason, version } };
}
