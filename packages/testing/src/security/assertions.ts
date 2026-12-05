/**
 * Error-payload safety checks.
 *
 * A client-visible error must be `{code, message, details?}`: a stable code, a
 * short human message, and only non-sensitive string details. It must never
 * carry SQL, driver errors, stack frames, exact coordinates, addresses, tokens
 * or provider keys.
 */

export interface ErrorPayloadShape {
  readonly code: string;
  readonly message: string;
  readonly details?: Record<string, string>;
  readonly requestId?: string;
}

const SQL_PATTERN =
  /\b(select\s+[\s\S]*\s+from\s+\w+|insert\s+into\s+\w+|update\s+\w+\s+set\b|delete\s+from\s+\w+|pg_[a-z_]+|postgres(?:ql)?|syntax error at or near|duplicate key value violates|relation\s+"?\w+"?\s+does not exist|deadlock detected)\b/i;

const STACK_PATTERN = /\n\s+at\s+[^\n]+\s+\(|\.ts:\d+:\d+|\.js:\d+:\d+/;

const CREDENTIAL_PATTERN =
  /\b(bearer\s+[a-z0-9._~+/=-]{10,}|aws_secret_access_key|aws_access_key_id|password\s*[:=]|client_secret|refresh_token|access_token\s*[:=])/i;

const JWT_PATTERN = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/;

const EXACT_LOCATION_PATTERN = /\b(latitude|longitude|address_line|addressline\d?|postcode|access_notes)\b/i;

const PROVIDER_PATTERN = /\b(x-amz-|signature=|sigv4|no such bucket|accessdenied|invalidaccesskeyid)\b/i;

const PUBLIC_PATTERNS: readonly { key: string; pattern: RegExp }[] = [
  { key: 'sql', pattern: SQL_PATTERN },
  { key: 'stack-trace', pattern: STACK_PATTERN },
  { key: 'credential', pattern: CREDENTIAL_PATTERN },
  { key: 'jwt', pattern: JWT_PATTERN },
  { key: 'exact-location', pattern: EXACT_LOCATION_PATTERN },
  { key: 'provider-detail', pattern: PROVIDER_PATTERN },
];

/**
 * Builds the JSON payload a client would see for an error-like object. Only
 * own enumerable properties are included, mirroring serialization; `stack` is
 * added explicitly when present so the check can catch a logger that spreads
 * the error onto a response.
 */
export function payloadOf(error: unknown): Record<string, unknown> {
  if (typeof error !== 'object' || error === null) return { value: String(error) };
  const record = error as Record<string, unknown>;
  const payload: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    const value = record[key];
    if (key === 'stack') continue;
    payload[key] = value;
  }
  if (typeof record['message'] === 'string') payload['message'] = record['message'];
  if (typeof record['code'] === 'string') payload['code'] = record['code'];
  if (typeof record['status'] === 'number') payload['status'] = record['status'];
  if (typeof record['name'] === 'string') payload['name'] = record['name'];
  if (typeof record['stack'] === 'string') payload['stack'] = record['stack'];
  return payload;
}

/** Returns the names of every public-safety rule the payload violates. */
export function findUnsafePayloadContent(payload: unknown): string[] {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const violations: string[] = [];
  for (const rule of PUBLIC_PATTERNS) {
    if (rule.pattern.test(serialized)) violations.push(rule.key);
  }
  return violations;
}

/** Returns the raw sensitive substrings that matched, for a readable failure. */
export function findSensitiveSubstrings(payload: unknown): string[] {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const found: string[] = [];
  for (const rule of PUBLIC_PATTERNS) {
    const match = rule.pattern.exec(serialized);
    if (match) found.push(`${rule.key}:${match[0].slice(0, 80)}`);
  }
  return found;
}

export interface EnvelopeIssue {
  readonly field: string;
  readonly problem: string;
}

/** Validates the `{code, message, details?}` envelope and its field limits. */
export function findEnvelopeIssues(payload: unknown): EnvelopeIssue[] {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return [{ field: 'payload', problem: 'must be an object' }];
  }
  const record = payload as Record<string, unknown>;
  const issues: EnvelopeIssue[] = [];
  const allowed = new Set(['code', 'message', 'details', 'requestId', 'status', 'name', 'stack']);

  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) issues.push({ field: key, problem: 'unexpected field in error payload' });
  }

  if (typeof record['code'] !== 'string' || record['code'] === '') {
    issues.push({ field: 'code', problem: 'must be a non-empty string' });
  } else if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(record['code'])) {
    issues.push({ field: 'code', problem: 'must be an uppercase snake-case code' });
  }

  if (typeof record['message'] !== 'string' || record['message'] === '') {
    issues.push({ field: 'message', problem: 'must be a non-empty string' });
  } else if (record['message'].length > 500) {
    issues.push({ field: 'message', problem: 'must be at most 500 characters' });
  }

  if (record['details'] !== undefined) {
    const details = record['details'];
    if (typeof details !== 'object' || details === null || Array.isArray(details)) {
      issues.push({ field: 'details', problem: 'must be an object of strings' });
    } else {
      for (const [key, value] of Object.entries(details)) {
        if (typeof value !== 'string') {
          issues.push({ field: `details.${key}`, problem: 'must be a string' });
        } else if (value.length > 200) {
          issues.push({ field: `details.${key}`, problem: 'must be at most 200 characters' });
        }
      }
    }
  }

  if (record['stack'] !== undefined) {
    issues.push({ field: 'stack', problem: 'stack traces must never be serialized' });
  }

  return issues;
}
