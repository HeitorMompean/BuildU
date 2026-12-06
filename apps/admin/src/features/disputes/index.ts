/**
 * Admin dispute resolution (R09-C).
 *
 * Resolution records an outcome and a summary; it never moves money and never
 * changes the booking status. The BFF allowlist entries below are the only
 * dispute routes the admin UI calls.
 */
export const DISPUTE_STATUSES = ['open', 'under_review', 'resolved', 'closed'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const OUTCOMES = ['customer', 'worker', 'split', 'no_action'] as const;
export type DisputeOutcome = (typeof OUTCOMES)[number];

export interface AdminDispute {
  readonly id: string;
  readonly bookingId: string;
  readonly openedBy: string;
  readonly status: DisputeStatus;
  readonly reason: string;
  readonly description: string;
  readonly evidence: ReadonlyArray<{ readonly mediaId: string; readonly status: string; readonly attachedAt: string }>;
  readonly resolution: {
    readonly outcome: DisputeOutcome;
    readonly summary: string;
    readonly resolvedAt: string;
    readonly resolvedBy: string;
  } | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
}

export interface AdminDisputePage {
  readonly items: readonly AdminDispute[];
  readonly nextCursor: string | null;
}

export const DISPUTES_BFF_PATHS = {
  list: '/api/bff/admin/disputes',
  detail: (id: string): string => `/api/bff/admin/disputes/${id}`,
  resolution: (id: string): string => `/api/bff/admin/disputes/${id}/resolution`,
} as const;

/** Additions this assignment makes to the BFF allowlist. */
export const DISPUTES_BFF_ALLOWLIST: readonly (string | RegExp)[] = [
  DISPUTES_BFF_PATHS.list,
  /^\/api\/bff\/admin\/disputes\/[0-9a-f-]{36}$/,
  /^\/api\/bff\/admin\/disputes\/[0-9a-f-]{36}\/resolution$/,
];

export class AdminDisputeApiError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super(code);
    this.name = 'AdminDisputeApiError';
  }
}

export interface AdminDisputesClient {
  list(input?: {
    readonly status?: DisputeStatus;
    readonly cursor?: string;
    readonly limit?: number;
  }): Promise<AdminDisputePage>;
  get(id: string): Promise<AdminDispute>;
  resolve(
    id: string,
    input: { readonly outcome: DisputeOutcome; readonly summary: string; readonly version: number },
  ): Promise<AdminDispute>;
}

export function createAdminDisputesClient(options: {
  readonly fetchImpl?: typeof fetch;
} = {}): AdminDisputesClient {
  const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const fetchImpl = options.fetchImpl ?? fetch;
    const response = await fetchImpl(path, {
      ...init,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) throw new AdminDisputeApiError(await codeFrom(response), response.status);
    return (await response.json()) as T;
  };

  return {
    list: (input = {}) => {
      const query = new URLSearchParams();
      if (input.status) query.set('status', input.status);
      if (input.cursor) query.set('cursor', input.cursor);
      if (input.limit !== undefined) query.set('limit', String(input.limit));
      const suffix = query.toString();
      return request<AdminDisputePage>(`${DISPUTES_BFF_PATHS.list}${suffix ? `?${suffix}` : ''}`);
    },
    get: (id) => request<AdminDispute>(DISPUTES_BFF_PATHS.detail(id)),
    resolve: (id, input) =>
      request<AdminDispute>(DISPUTES_BFF_PATHS.resolution(id), {
        method: 'POST',
        body: JSON.stringify(input),
      }),
  };
}

export type ResolutionInput =
  | {
      readonly ok: true;
      readonly value: { readonly outcome: DisputeOutcome; readonly summary: string; readonly version: number };
    }
  | { readonly ok: false; readonly message: string };

/** Resolved/closed cases have no further transition; a summary is required. */
export function resolutionInput(
  dispute: AdminDispute,
  outcome: DisputeOutcome,
  summary: string,
): ResolutionInput {
  if (dispute.status !== 'open' && dispute.status !== 'under_review') {
    return { ok: false, message: 'This dispute is already closed.' };
  }
  if (!OUTCOMES.includes(outcome)) {
    return { ok: false, message: 'Choose an outcome.' };
  }
  const trimmed = summary.trim();
  if (trimmed.length < 20) {
    return { ok: false, message: 'Explain the resolution in at least 20 characters.' };
  }
  if (trimmed.length > 4000) {
    return { ok: false, message: 'Keep the resolution under 4000 characters.' };
  }
  return { ok: true, value: { outcome, summary: trimmed, version: dispute.version } };
}

export function applyResolution(
  items: readonly AdminDispute[],
  updated: AdminDispute,
): readonly AdminDispute[] {
  return items.map((dispute) => (dispute.id === updated.id ? updated : dispute));
}

export function isResolvable(status: DisputeStatus): boolean {
  return status === 'open' || status === 'under_review';
}

export function filterDisputes(
  items: readonly AdminDispute[],
  status: DisputeStatus | 'all',
): readonly AdminDispute[] {
  return status === 'all' ? items : items.filter((dispute) => dispute.status === status);
}

const SAFE_MESSAGES: Record<string, string> = {
  STALE_VERSION: 'This dispute changed elsewhere. Reload it before resolving.',
  INVALID_RESOLUTION: 'Explain the resolution in at least 20 characters.',
  FORBIDDEN: 'Your account cannot resolve disputes.',
  DISPUTE_NOT_FOUND: 'This dispute no longer exists. Reload the queue.',
};

export function disputeErrorMessage(code: string | null): string {
  if (!code) return 'The dispute could not be updated. Try again.';
  return SAFE_MESSAGES[code] ?? 'The dispute could not be updated. Try again.';
}

export function outcomeLabel(outcome: DisputeOutcome): string {
  switch (outcome) {
    case 'customer':
      return 'In the customer’s favour';
    case 'worker':
      return 'In the worker’s favour';
    case 'split':
      return 'Split';
    default:
      return 'No action';
  }
}

async function codeFrom(response: { json: () => Promise<unknown> }): Promise<string> {
  try {
    const body = (await response.json()) as { code?: unknown };
    if (typeof body.code === 'string' && /^[A-Z0-9_]{3,64}$/.test(body.code)) return body.code;
  } catch {
    // A non-JSON error body carries no safe code.
  }
  return 'DISPUTES_UNAVAILABLE';
}
