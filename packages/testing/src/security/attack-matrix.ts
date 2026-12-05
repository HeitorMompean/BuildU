/**
 * Attack matrix for Round 6.
 *
 * One entry per (surface, attack) pair. `testId` is the stable prefix used in
 * the test title so a reviewer can map a matrix row to a failing test.
 * `expectation` is the control the specification requires, not what the code
 * happens to do: a test that finds the control missing is a finding.
 */
export type AttackSurface =
  | 'auth'
  | 'identity'
  | 'workers'
  | 'jobs'
  | 'matching'
  | 'quotes'
  | 'bookings'
  | 'media'
  | 'serialization';

export interface AttackMatrixEntry {
  readonly surface: AttackSurface;
  readonly attack: string;
  readonly expectation: string;
  readonly testId: string;
}

export const ATTACK_MATRIX: readonly AttackMatrixEntry[] = [
  {
    surface: 'auth',
    attack: 'forged, unsigned, expired, malformed or algorithm-swapped token',
    expectation: 'every request is rejected before any data access',
    testId: 'auth/token',
  },
  {
    surface: 'auth',
    attack: 'anonymous caller on a participant or operator surface',
    expectation: 'FORBIDDEN, no repository access',
    testId: 'auth/anonymous',
  },
  {
    surface: 'auth',
    attack: 'admin token on the customer/worker pool',
    expectation: 'admin cannot act as a worker or customer',
    testId: 'auth/role-confusion',
  },
  {
    surface: 'auth',
    attack: 'customer or worker token on an operator route',
    expectation: 'FORBIDDEN for missing permission',
    testId: 'auth/admin-route',
  },
  {
    surface: 'auth',
    attack: 'admin with a different permission set',
    expectation: 'least privilege is enforced per permission, not by role',
    testId: 'auth/permission-set',
  },
  {
    surface: 'identity',
    attack: 'cross-user profile read/write by id',
    expectation: 'only the caller’s own record, or an operator with permission',
    testId: 'identity/idor',
  },
  {
    surface: 'identity',
    attack: 'mass assignment of role, status, rating, completedJobs, version',
    expectation: 'server-owned fields are ignored',
    testId: 'identity/mass-assignment',
  },
  {
    surface: 'workers',
    attack: 'free-form verification status change',
    expectation: 'only the operator transition endpoint may change verification',
    testId: 'workers/status-forgery',
  },
  {
    surface: 'workers',
    attack: 'unverified or suspended worker accepting an opportunity / quoting',
    expectation: 'WORKER_NOT_VERIFIED / suspended worker is ineligible',
    testId: 'workers/ineligible',
  },
  {
    surface: 'jobs',
    attack: 'cross-customer read, edit or cancel',
    expectation: 'owner, booked worker or operator with permission only',
    testId: 'jobs/idor',
  },
  {
    surface: 'jobs',
    attack: 'exact address or coordinates to a non-participant or pre-booking worker',
    expectation: 'only a rounded area is ever serialized',
    testId: 'jobs/location-leak',
  },
  {
    surface: 'jobs',
    attack: 'mass assignment of status, customer, currency or budget',
    expectation: 'server-derived state only',
    testId: 'jobs/mass-assignment',
  },
  {
    surface: 'matching',
    attack: 'listing or acting on another worker’s opportunity',
    expectation: 'own worker profile only; FORBIDDEN otherwise',
    testId: 'matching/idor',
  },
  {
    surface: 'matching',
    attack: 'repeated accept/decline, accept after expiry, accept after the job moved on',
    expectation: 'repeat is idempotent; expired or moved-on is a conflict',
    testId: 'matching/replay',
  },
  {
    surface: 'quotes',
    attack: 'quoting a job without an accepted opportunity, or another worker’s job',
    expectation: 'OPPORTUNITY_NOT_ACCEPTED / FORBIDDEN',
    testId: 'quotes/idor',
  },
  {
    surface: 'quotes',
    attack: 'customer accepting a quote on a job they do not own',
    expectation: 'FORBIDDEN_ACTOR',
    testId: 'quotes/owner',
  },
  {
    surface: 'quotes',
    attack: 'client-supplied total, wrong currency, negative/float/overflow minor units',
    expectation: 'server derives the total; mismatches and bad values are rejected',
    testId: 'quotes/money',
  },
  {
    surface: 'quotes',
    attack: 'replayed submit or accept with a changed payload / two simultaneous accepts',
    expectation: 'immutable submitted quote; exactly one accepted quote and one booking',
    testId: 'quotes/replay',
  },
  {
    surface: 'quotes',
    attack: 'reject or withdraw by the wrong actor',
    expectation: 'job owner rejects, quoting worker withdraws, nobody else',
    testId: 'quotes/actor',
  },
  {
    surface: 'bookings',
    attack: 'non-participant read, start, complete or cancel',
    expectation: 'participant or operator permission only',
    testId: 'bookings/idor',
  },
  {
    surface: 'bookings',
    attack: 'worker forcing the system-only payment scheduling step',
    expectation: 'PAYMENT_CONFIRMATION_REQUIRED',
    testId: 'bookings/payment-seam',
  },
  {
    surface: 'bookings',
    attack: 'invalid or terminal transition, version replay',
    expectation: 'INVALID_TRANSITION / TERMINAL_STATE / STALE_VERSION',
    testId: 'bookings/transitions',
  },
  {
    surface: 'bookings',
    attack: 'editing or deleting status history',
    expectation: 'append-only database trigger rejects it',
    testId: 'bookings/history-tamper',
  },
  {
    surface: 'media',
    attack: 'cross-user upload completion or download by id',
    expectation: 'indistinguishable from a missing asset (404)',
    testId: 'media/idor',
  },
  {
    surface: 'media',
    attack: 'download of a quarantined, processing or rejected asset',
    expectation: 'MEDIA_NOT_READY',
    testId: 'media/not-ready',
  },
  {
    surface: 'media',
    attack: 'client-chosen object key or owner',
    expectation: 'server-generated key, owner from the principal',
    testId: 'media/key',
  },
  {
    surface: 'media',
    attack: 'spoofed MIME, SVG, executable, polyglot, truncated, oversize, decompression bomb',
    expectation: 'rejected, asset left rejected and unreadable',
    testId: 'media/malicious-bytes',
  },
  {
    surface: 'media',
    attack: 'attaching someone else’s asset, or a non-ready asset, to a resource',
    expectation: 'FORBIDDEN / MEDIA_NOT_READY / PURPOSE_MISMATCH',
    testId: 'media/attachment',
  },
  {
    surface: 'media',
    attack: 'EXIF/GPS surviving processing, or a long-lived signed URL',
    expectation: 'metadata stripped; signed URL stays short lived',
    testId: 'media/metadata',
  },
  {
    surface: 'serialization',
    attack: 'SQL, driver text, stack frames, tokens or exact coordinates in an error',
    expectation: 'stable code plus a short message only',
    testId: 'serialization/error-envelope',
  },
];

/** Entries for one surface, for a per-module test file. */
export function attacksFor(surface: AttackSurface): readonly AttackMatrixEntry[] {
  return ATTACK_MATRIX.filter((entry) => entry.surface === surface);
}
