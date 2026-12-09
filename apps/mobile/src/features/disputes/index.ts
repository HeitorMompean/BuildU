/**
 * Disputes feature (R09-C).
 *
 * The server authorises every evidence id (owner, purpose, moderation state)
 * before a dispute exists; this module only checks shape and length so an
 * obviously invalid form never leaves the device.
 */
export const DISPUTE_REASONS = [
  'not_completed',
  'quality',
  'safety',
  'payment_issue',
  'other',
] as const;

export type DisputeReason = (typeof DISPUTE_REASONS)[number];

export const DISPUTE_REASON_LABELS: Record<DisputeReason, string> = {
  not_completed: 'The work was not finished',
  quality: 'The quality was not acceptable',
  safety: 'A safety issue',
  payment_issue: 'A payment issue',
  other: 'Something else',
};

export const MIN_DESCRIPTION = 20;
export const MAX_DESCRIPTION = 4000;
export const MAX_EVIDENCE = 10;

export interface DisputeFormValues {
  readonly reason: DisputeReason;
  readonly description: string;
  readonly evidenceMediaIds?: readonly string[];
}

export type DisputeValidation =
  | {
      readonly ok: true;
      readonly value: {
        readonly reason: DisputeReason;
        readonly description: string;
        readonly evidenceMediaIds?: string[];
      };
    }
  | { readonly ok: false; readonly message: string };

export function validateDispute(form: DisputeFormValues): DisputeValidation {
  if (!DISPUTE_REASONS.includes(form.reason)) {
    return { ok: false, message: 'Choose a reason for the dispute.' };
  }
  const description = form.description.trim();
  if (description.length < MIN_DESCRIPTION) {
    return { ok: false, message: `Describe the problem in at least ${MIN_DESCRIPTION} characters.` };
  }
  if (description.length > MAX_DESCRIPTION) {
    return { ok: false, message: `Keep the description under ${MAX_DESCRIPTION} characters.` };
  }
  const evidence = [...new Set(form.evidenceMediaIds ?? [])];
  if (evidence.length > MAX_EVIDENCE) {
    return { ok: false, message: `Attach at most ${MAX_EVIDENCE} items of evidence.` };
  }
  return {
    ok: true,
    value: {
      reason: form.reason,
      description,
      ...(evidence.length > 0 ? { evidenceMediaIds: evidence } : {}),
    },
  };
}

/** Booking states in which a dispute can never succeed. */
export const PRE_COMPLETION_STATUSES: ReadonlySet<string> = new Set([
  'pending_payment',
  'scheduled',
  'in_progress',
  'cancelled',
]);

/**
 * Local gating only; the server re-checks eligibility and the window.
 *
 * Only a status known to be pre-completion hides the form. A missing booking
 * or a state this build does not know keeps the entry point open, because the
 * server is the authority.
 */
export function canOpenDispute(
  booking: { readonly status: string } | null | undefined,
): boolean {
  if (!booking) return true;
  return !PRE_COMPLETION_STATUSES.has(booking.status);
}

export interface DisputeDto {
  readonly id: string;
  readonly bookingId: string;
  readonly openedBy: string;
  readonly status: 'open' | 'under_review' | 'resolved' | 'closed';
  readonly reason: DisputeReason;
  readonly description: string;
  readonly evidence: ReadonlyArray<{ readonly mediaId: string; readonly status: string; readonly attachedAt: string }>;
  readonly resolution: {
    readonly outcome: 'customer' | 'worker' | 'split' | 'no_action';
    readonly summary: string;
    readonly resolvedAt: string;
    readonly resolvedBy: string;
  } | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
}

export class DisputeApiError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super(code);
    this.name = 'DisputeApiError';
  }
}

export interface DisputesClient {
  openDispute(bookingId: string, body: object, idempotencyKey: string): Promise<DisputeDto>;
  getDispute(id: string): Promise<DisputeDto>;
}

export function createDisputesClient(options: {
  readonly baseUrl: string;
  readonly getToken: () => string | null;
  readonly fetchImpl?: typeof fetch;
}): DisputesClient {
  const request = async (path: string, init?: RequestInit): Promise<DisputeDto> => {
    const fetchImpl = options.fetchImpl ?? fetch;
    const token = options.getToken();
    const response = await fetchImpl(`${options.baseUrl}${path}`, {
      ...init,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) throw new DisputeApiError(await codeFrom(response), response.status);
    return (await response.json()) as DisputeDto;
  };

  return {
    openDispute: (bookingId, body, idempotencyKey) =>
      request(`/v1/bookings/${bookingId}/disputes`, {
        method: 'POST',
        headers: { 'idempotency-key': idempotencyKey },
        body: JSON.stringify(body),
      }),
    getDispute: (id) => request(`/v1/disputes/${id}`),
  };
}

export async function openDispute(
  client: DisputesClient,
  bookingId: string,
  form: DisputeFormValues,
  idempotencyKey: string,
): Promise<DisputeDto> {
  const validation = validateDispute(form);
  if (!validation.ok) throw new DisputeApiError('INVALID_DISPUTE', 400);
  return client.openDispute(bookingId, validation.value, idempotencyKey);
}

/** A resolved case always reads as closed to the other party. */
export function disputeStatusLabel(status: DisputeDto['status']): string {
  switch (status) {
    case 'open':
      return 'Submitted';
    case 'under_review':
      return 'Under review';
    case 'resolved':
      return 'Resolved';
    default:
      return 'Closed';
  }
}

const SAFE_MESSAGES: Record<string, string> = {
  DISPUTE_ALREADY_OPEN: 'This booking already has an open dispute.',
  DISPUTE_NOT_ELIGIBLE: 'A dispute can only be opened after the booking is completed.',
  DISPUTE_WINDOW_CLOSED: 'The window for opening a dispute on this booking has closed.',
  UNOWNED_EVIDENCE: 'One of the attachments cannot be used here. Remove it and try again.',
  FORBIDDEN: 'Only the customer or worker on this booking can open a dispute.',
  INVALID_DESCRIPTION: 'Describe the problem in a little more detail.',
};

export function disputeErrorMessage(code: string | null): string {
  if (!code) return 'Your report could not be sent. Try again.';
  return SAFE_MESSAGES[code] ?? 'Your report could not be sent. Try again.';
}

async function codeFrom(response: { json: () => Promise<unknown> }): Promise<string> {
  try {
    const body = (await response.json()) as { code?: unknown };
    if (typeof body.code === 'string' && /^[A-Z0-9_]{3,64}$/.test(body.code)) return body.code;
  } catch {
    // A non-JSON error body carries no safe code.
  }
  return 'DISPUTE_FAILED';
}
