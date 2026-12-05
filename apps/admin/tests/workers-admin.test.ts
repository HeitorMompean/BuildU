import { describe, expect, it } from 'vitest';

import {
  decideWorkerVerification,
  getAdminWorker,
  listAdminWorkers,
  type AdminWorker,
} from '../src/features/workers/api.js';
import { parseWorkerListFilters, workerListHref } from '../src/features/workers/filters.js';
import { verificationStatusLabel } from '../src/features/workers/labels.js';
import { parseVerificationDecision } from '../src/features/workers/verification.js';
import { hasPermission } from '../src/server/permissions.js';
import type { AdminSession } from '../src/server/auth.js';
import { API, jsonResponse, spyFetch } from './support.js';

const ADMIN_ISSUER = 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ADMIN';
const WORKER_ID = '22222222-2222-4222-8222-222222222222';

function session(groups: string[], issuer = ADMIN_ISSUER): AdminSession {
  return {
    sub: 'sub',
    email: null,
    name: null,
    groups,
    issuer,
    expiresAt: Date.now() + 60_000,
    accessToken: 'token',
  };
}

const worker: AdminWorker = {
  id: WORKER_ID,
  userId: '33333333-3333-4333-8333-333333333333',
  displayName: 'Grace',
  verificationStatus: 'pending',
  ratingCount: 0,
  createdAt: '2026-02-03T04:05:06.000Z',
  version: 2,
};

describe('worker list filters', () => {
  it('accepts only documented verification states and bounded queries', () => {
    expect(parseWorkerListFilters({ verificationStatus: 'pending', query: 'grace' })).toEqual({
      verificationStatus: 'pending',
      query: 'grace',
    });
    expect(parseWorkerListFilters({ verificationStatus: 'approved' })).toEqual({});
    expect(parseWorkerListFilters({ query: 'x'.repeat(121), cursor: 'c' })).toEqual({ cursor: 'c' });
  });

  it('keeps filters when paging', () => {
    expect(workerListHref({ verificationStatus: 'pending' }, 'next')).toBe(
      '/workers?verificationStatus=pending&cursor=next',
    );
    expect(workerListHref({})).toBe('/workers');
  });
});

describe('verification decision validation', () => {
  it('requires confirmation, a documented decision, a reason, and a version', () => {
    expect(parseVerificationDecision({ decision: 'verify', reason: 'checked', version: '1' })).toEqual({
      ok: false,
      error: 'CONFIRMATION_REQUIRED',
    });
    expect(
      parseVerificationDecision({ confirm: 'yes', decision: 'delete', reason: 'checked', version: '1' }),
    ).toEqual({ ok: false, error: 'INVALID_DECISION' });
    expect(
      parseVerificationDecision({ confirm: 'yes', decision: 'reject', reason: 'no', version: '1' }),
    ).toEqual({ ok: false, error: 'INVALID_REASON' });
    expect(
      parseVerificationDecision({ confirm: 'yes', decision: 'suspend', reason: 'abuse', version: '0' }),
    ).toEqual({ ok: false, error: 'INVALID_VERSION' });
  });

  it('accepts each documented decision', () => {
    for (const decision of ['verify', 'reject', 'suspend'] as const) {
      expect(
        parseVerificationDecision({
          confirm: 'yes',
          decision,
          reason: ' evidence reviewed ',
          version: '4',
        }),
      ).toEqual({ ok: true, input: { decision, reason: 'evidence reviewed', version: 4 } });
    }
  });
});

describe('admin worker API', () => {
  it('lists workers with the verified filters only', async () => {
    const spy = spyFetch(() => jsonResponse(200, { items: [worker], nextCursor: null }));
    const page = await listAdminWorkers(
      { verificationStatus: 'pending' },
      { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl },
    );

    expect(page.items).toHaveLength(1);
    expect(spy.calls[0]?.url).toBe(
      'https://api.example.com/v1/admin/workers?verificationStatus=pending',
    );
  });

  it('reads one worker and refuses a malformed id', async () => {
    const spy = spyFetch(() => jsonResponse(200, worker));
    await getAdminWorker(WORKER_ID, {
      baseUrl: API.baseUrl,
      token: API.token,
      fetchImpl: spy.fetchImpl,
    });
    expect(spy.calls[0]?.url).toBe(`https://api.example.com/v1/admin/workers/${WORKER_ID}`);

    await expect(
      getAdminWorker('abc', { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl }),
    ).rejects.toMatchObject({ code: 'INVALID_ID' });
  });

  it('posts the decision with the rendered version', async () => {
    const spy = spyFetch(() =>
      jsonResponse(200, { ...worker, verificationStatus: 'verified', version: 3 }),
    );
    const updated = await decideWorkerVerification(
      WORKER_ID,
      { decision: 'verify', reason: 'documents checked', version: 2 },
      { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl },
    );

    expect(updated.verificationStatus).toBe('verified');
    expect(spy.calls[0]?.method).toBe('POST');
    expect(spy.calls[0]?.url).toBe(
      `https://api.example.com/v1/admin/workers/${WORKER_ID}/verification`,
    );
    expect(JSON.parse(spy.calls[0]?.body ?? '{}')).toEqual({
      decision: 'verify',
      reason: 'documents checked',
      version: 2,
    });
  });

  it('surfaces a replayed decision as a version conflict', async () => {
    const spy = spyFetch(() => jsonResponse(409, { code: 'VERSION_CONFLICT' }));
    await expect(
      decideWorkerVerification(
        WORKER_ID,
        { decision: 'verify', reason: 'documents checked', version: 2 },
        { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });
});

describe('worker verification permissions', () => {
  it('keeps each fixed read group inside its documented resource set', () => {
    // support reads users/jobs/bookings/disputes; operations reads everything
    // except payments and payouts. Neither may decide verification.
    expect(hasPermission(session(['support']), 'workers:read', ADMIN_ISSUER)).toBe(false);
    expect(hasPermission(session(['operations']), 'workers:read', ADMIN_ISSUER)).toBe(true);
    for (const groups of [['support'], ['operations']]) {
      expect(hasPermission(session(groups), 'workers:verify', ADMIN_ISSUER)).toBe(false);
    }
  });

  it('grants verification only to the admin group in the admin pool', () => {
    expect(hasPermission(session(['admin']), 'workers:verify', ADMIN_ISSUER)).toBe(true);
    expect(
      hasPermission(
        session(['admin'], 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_CUSTOMER'),
        'workers:verify',
        ADMIN_ISSUER,
      ),
    ).toBe(false);
  });

  it('labels every verification state', () => {
    expect(verificationStatusLabel('pending')).toBe('Pending review');
    expect(verificationStatusLabel('other')).toBe('Unknown');
  });
});
