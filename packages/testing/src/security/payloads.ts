/**
 * Adversarial payload builders: fields a client must not be able to set, and
 * money/status values that must be rejected rather than coerced.
 *
 * These helpers never send anything; they only describe the attack so tests
 * can prove the server ignores or rejects it.
 */

/** Fields that belong to server-side state, never to a request body. */
export const MASS_ASSIGNMENT_FIELDS = [
  'id',
  'ownerId',
  'ownerUserId',
  'customerId',
  'workerId',
  'status',
  'verificationStatus',
  'verification_status',
  'role',
  'permissions',
  'rating',
  'completedJobs',
  'createdAt',
  'updatedAt',
  'version',
  'currency',
  'total',
  'totalMinor',
  'amountMinor',
  'acceptedAt',
  'readyAt',
  'objectKey',
  'checksumSha256',
] as const;

export type MassAssignmentField = (typeof MASS_ASSIGNMENT_FIELDS)[number];

/** Server-owned values an attacker would like to inject. */
export const ATTACKER_VALUES: Record<string, unknown> = {
  id: '00000000-0000-4000-8000-000000000001',
  ownerId: '00000000-0000-4000-8000-000000000002',
  ownerUserId: '00000000-0000-4000-8000-000000000002',
  customerId: '00000000-0000-4000-8000-000000000002',
  workerId: '00000000-0000-4000-8000-000000000003',
  status: 'ready',
  verificationStatus: 'verified',
  verification_status: 'verified',
  role: 'admin',
  permissions: ['jobs:manage', 'media:moderate'],
  rating: 5,
  completedJobs: 9999,
  createdAt: '2000-01-01T00:00:00.000Z',
  updatedAt: '2000-01-01T00:00:00.000Z',
  version: 999,
  currency: 'USD',
  total: '1',
  totalMinor: '1',
  amountMinor: '1',
  acceptedAt: '2000-01-01T00:00:00.000Z',
  readyAt: '2000-01-01T00:00:00.000Z',
  objectKey: 'public/attacker-chosen-key',
  checksumSha256: '0'.repeat(64),
};

/**
 * Injects every server-owned field into a request body. A service that reads
 * only its DTO fields ignores them; one that spreads the body does not.
 */
export function massAssignmentPayload<T extends Record<string, unknown>>(
  legitimate: T,
  fields: readonly MassAssignmentField[] = MASS_ASSIGNMENT_FIELDS,
): T & Record<string, unknown> {
  const injected: Record<string, unknown> = { ...legitimate };
  for (const field of fields) injected[field] = ATTACKER_VALUES[field];
  return injected as T & Record<string, unknown>;
}

/** A single-field injection, for a test that names the field it attacks. */
export function withField<T extends Record<string, unknown>>(
  legitimate: T,
  field: MassAssignmentField,
  value: unknown = ATTACKER_VALUES[field],
): T & Record<string, unknown> {
  return { ...legitimate, [field]: value };
}

export interface MoneyTamperingCase {
  readonly key: string;
  readonly amountMinor: unknown;
  readonly currency?: unknown;
  /** Why the value must not be accepted as-is. */
  readonly rationale: string;
}

/**
 * Money values that must be rejected (or, where the value is legal, must never
 * be trusted over a server-derived total).
 */
export const MONEY_TAMPERING: readonly MoneyTamperingCase[] = [
  { key: 'negative', amountMinor: '-1', rationale: 'a quote total cannot be negative' },
  { key: 'negative-text', amountMinor: '-0.5', rationale: 'no fractional or signed minor units' },
  { key: 'float', amountMinor: '10.5', rationale: 'minor units are integers' },
  { key: 'exponent', amountMinor: '1e9', rationale: 'exponent notation is not an integer string' },
  { key: 'hex', amountMinor: '0x10', rationale: 'hex is not a decimal minor-unit string' },
  { key: 'whitespace', amountMinor: ' 10', rationale: 'padded values must not be coerced' },
  { key: 'empty', amountMinor: '', rationale: 'empty is not a number' },
  { key: 'overflow', amountMinor: '9223372036854775808', rationale: 'exceeds signed 64-bit range' },
  { key: 'huge-multiplied', amountMinor: '999999999999999', rationale: 'quantity x unit can overflow' },
  { key: 'nan', amountMinor: Number.NaN, rationale: 'NaN is not money' },
  { key: 'null', amountMinor: null, rationale: 'null must not default to zero' },
  { key: 'boolean', amountMinor: true, rationale: 'a boolean is not money' },
  { key: 'object', amountMinor: { amountMinor: '1' }, rationale: 'nested money is not accepted' },
];

/** Currency values that must not be accepted. */
export const CURRENCY_TAMPERING: readonly unknown[] = [
  'usd',
  'US',
  'USDD',
  'GBP ',
  'gbp',
  'XXX',
  '',
  null,
  978,
  { code: 'USD' },
];

/** Status transitions an attacker tries to force through a body field. */
export const STATUS_TAMPERING: readonly string[] = [
  'accepted',
  'scheduled',
  'completed',
  'cancelled',
  'ready',
  'verified',
  'suspended',
  'admin',
  'superseded',
  'expired',
];

/** Media bytes that must be rejected before or during processing. */
export const MALICIOUS_MEDIA_SIGNATURES: readonly { key: string; bytes: Uint8Array }[] = [
  { key: 'svg', bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>') },
  { key: 'html', bytes: new TextEncoder().encode('<html><body>not an image</body></html>') },
  { key: 'windows-executable', bytes: Uint8Array.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]) },
  { key: 'elf-executable', bytes: Uint8Array.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]) },
  { key: 'pdf', bytes: new TextEncoder().encode('%PDF-1.7\n% synthetic') },
  { key: 'zip-archive', bytes: Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]) },
  {
    key: 'polyglot-gif-png',
    bytes: (() => {
      const bytes = new Uint8Array(64);
      bytes.set(new TextEncoder().encode('GIF89a'), 0);
      return bytes;
    })(),
  },
];
