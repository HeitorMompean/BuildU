import { describe, expect, it } from 'vitest';

import {
  findEnvelopeIssues,
  findSensitiveSubstrings,
  findUnsafePayloadContent,
  payloadOf,
} from './assertions.js';
import { ATTACK_MATRIX, attacksFor } from './attack-matrix.js';
import {
  ATTACKER_VALUES,
  MASS_ASSIGNMENT_FIELDS,
  MONEY_TAMPERING,
  massAssignmentPayload,
  withField,
} from './payloads.js';
import {
  ADMIN_OPERATOR,
  ATTACKERS,
  CUSTOMER_A,
  SECURITY_IDS,
  SUSPENDED_WORKER,
  UNVERIFIED_WORKER,
  WORKER_A,
  principalFor,
} from './principals.js';
import {
  EXPIRED_ADMIN_TOKEN,
  FORGED_ADMIN_TOKEN,
  INVALID_AUTHORIZATION_HEADERS,
  MALFORMED_TOKEN,
  looksLikeJwt,
  unexpiredClaims,
} from './tokens.js';

describe('synthetic principals', () => {
  it('maps each kind onto the domain principal shape', () => {
    expect(principalFor(CUSTOMER_A)).toEqual({ kind: 'customer', userId: SECURITY_IDS.customerA });
    expect(principalFor(WORKER_A)).toEqual({ kind: 'worker', userId: SECURITY_IDS.workerAUser });
    const operator = principalFor(ADMIN_OPERATOR);
    expect(operator).toMatchObject({ kind: 'admin' });
    expect(operator.kind === 'admin' ? operator.permissions : []).toContain('jobs:manage');
  });

  it('keeps suspended and unverified workers distinguishable', () => {
    expect(UNVERIFIED_WORKER.verification).toBe('pending');
    expect(UNVERIFIED_WORKER.accountStatus).toBe('active');
    expect(SUSPENDED_WORKER.verification).toBe('suspended');
    expect(SUSPENDED_WORKER.accountStatus).toBe('suspended');
  });

  it('uses only synthetic, unique identities', () => {
    const ids = ATTACKERS.map((actor) => actor.userId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });
});

describe('synthetic tokens', () => {
  it('never produces a verifiable signature', () => {
    expect(looksLikeJwt(FORGED_ADMIN_TOKEN.token)).toBe(true);
    expect(FORGED_ADMIN_TOKEN.token.split('.')[2]).not.toBe('');
    expect(FORGED_ADMIN_TOKEN.expected).toBe('reject');
    expect(MALFORMED_TOKEN.token).toBe('not-a-jwt');
  });

  it('marks the expired fixture as expired', () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    expect(EXPIRED_ADMIN_TOKEN.claims.exp).toBeLessThan(nowSeconds);
  });

  it('exposes an authorization-header matrix with no duplicate attacks', () => {
    const keys = INVALID_AUTHORIZATION_HEADERS.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const entry of INVALID_AUTHORIZATION_HEADERS) {
      expect(entry.header.length).toBeGreaterThan(0);
      expect(entry.header.startsWith('Bearer ') || entry.key === 'not-bearer' || entry.key === 'raw-token').toBe(true);
    }
  });

  it('can build fresh claims for a specific subject', () => {
    const claims = unexpiredClaims(SECURITY_IDS.customerB);
    expect(claims.sub).toBe(SECURITY_IDS.customerB);
    expect(claims.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });
});

describe('adversarial payloads', () => {
  it('injects every server-owned field without losing legitimate ones', () => {
    const payload = massAssignmentPayload({ contentType: 'image/png', byteSize: 10 });
    expect(payload['contentType']).toBe('image/png');
    expect(payload['byteSize']).toBe(10);
    for (const field of MASS_ASSIGNMENT_FIELDS) {
      expect(payload[field]).toEqual(ATTACKER_VALUES[field]);
    }
  });

  it('injects a single named field', () => {
    const payload = withField({ purpose: 'job_photo' }, 'status', 'ready');
    expect(payload).toEqual({ purpose: 'job_photo', status: 'ready' });
  });

  it('covers non-integer, negative and overflow money', () => {
    const keys = MONEY_TAMPERING.map((entry) => entry.key);
    expect(keys).toEqual(
      expect.arrayContaining(['negative', 'float', 'overflow', 'hex', 'nan', 'null']),
    );
  });
});

describe('error-payload safety checks', () => {
  it('accepts a clean envelope', () => {
    const payload = { code: 'QUOTE_EXPIRED', message: 'the quote expired' };
    expect(findUnsafePayloadContent(payload)).toEqual([]);
    expect(findEnvelopeIssues(payload)).toEqual([]);
  });

  it('flags SQL, stack traces, credentials and exact locations', () => {
    expect(findUnsafePayloadContent({ message: 'select id from jobs where id = $1' })).toContain('sql');
    expect(findUnsafePayloadContent({ message: 'boom\n    at QuotesService.accept (quotes.service.ts:12:3)' }))
      .toContain('stack-trace');
    expect(findUnsafePayloadContent({ message: 'Bearer abcdefghijklmnop' })).toContain('credential');
    expect(findUnsafePayloadContent({ message: 'latitude 51.5074' })).toContain('exact-location');
    expect(findUnsafePayloadContent({ message: 'x-amz-signature=deadbeef' })).toContain('provider-detail');
  });

  it('never serializes a stack, a raw driver field or a non-string detail', () => {
    const error = Object.assign(new Error('duplicate key value violates unique constraint'), {
      code: '23505',
      detail: 'Key (job_id)=(…) already exists.',
      stack: 'Error\n    at Foo (bar.ts:1:1)',
    });
    const payload = payloadOf(error);
    expect(payload['stack']).toBeDefined();

    const issues = findEnvelopeIssues(payload);
    expect(issues.map((issue) => issue.field)).toEqual(
      expect.arrayContaining(['code', 'detail', 'stack']),
    );
  });

  it('reports the sensitive substring so a failure is actionable', () => {
    const found = findSensitiveSubstrings({ message: 'password=hunter2' });
    expect(found.join(',')).toContain('credential');
  });

  it('rejects an over-long message and a non-object payload', () => {
    expect(findEnvelopeIssues({ code: 'A_B', message: 'x'.repeat(501) })).toContainEqual({
      field: 'message',
      problem: 'must be at most 500 characters',
    });
    expect(findEnvelopeIssues('nope')).toEqual([{ field: 'payload', problem: 'must be an object' }]);
  });
});

describe('attack matrix', () => {
  it('covers every Round 6 surface and has unique test ids per row', () => {
    const surfaces = new Set(ATTACK_MATRIX.map((entry) => entry.surface));
    for (const surface of ['auth', 'identity', 'workers', 'jobs', 'matching', 'quotes', 'bookings', 'media', 'serialization'] as const) {
      expect(surfaces.has(surface)).toBe(true);
      expect(attacksFor(surface).length).toBeGreaterThan(0);
    }
    for (const entry of ATTACK_MATRIX) {
      expect(entry.attack.length).toBeGreaterThan(0);
      expect(entry.expectation.length).toBeGreaterThan(0);
      expect(entry.testId).toMatch(/^[a-z]+\/[a-z-]+$/);
    }
  });
});
