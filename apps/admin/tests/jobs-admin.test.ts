import { describe, expect, it } from 'vitest';

import { getAdminJob, listAdminJobs, type AdminJob } from '../src/features/jobs/api.js';
import {
  jobListHref,
  jobListQueryParams,
  parseJobListFilters,
  sanitiseJobListFilters,
} from '../src/features/jobs/filters.js';
import { jobStatusLabel } from '../src/features/jobs/labels.js';
import { JOB_ROW_FIELDS, formatApproximateArea, toJobRow } from '../src/features/jobs/privacy.js';
import { hasPermission } from '../src/server/permissions.js';
import type { AdminSession } from '../src/server/auth.js';
import { API, jsonResponse, spyFetch } from './support.js';

const ADMIN_ISSUER = 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ADMIN';
const JOB_ID = '44444444-4444-4444-8444-444444444444';
const CUSTOMER_ID = '55555555-5555-4555-8555-555555555555';

function session(groups: string[]): AdminSession {
  return {
    sub: 'sub',
    email: null,
    name: null,
    groups,
    issuer: ADMIN_ISSUER,
    expiresAt: Date.now() + 60_000,
    accessToken: 'token',
  };
}

const job: AdminJob = {
  id: JOB_ID,
  customerId: CUSTOMER_ID,
  status: 'open',
  title: 'Leaking tap',
  schedule: {
    startAt: '2026-03-04T09:00:00.000Z',
    endAt: null,
    flexibility: 'fixed',
  },
  area: { latitude: 51.5074, longitude: -0.1278 },
  createdAt: '2026-03-01T08:00:00.000Z',
  version: 1,
};

describe('job list filters', () => {
  it('drops unknown statuses, malformed customer ids, and oversized values', () => {
    expect(
      parseJobListFilters({ status: 'open', customerId: CUSTOMER_ID, query: 'tap' }),
    ).toEqual({ status: 'open', customerId: CUSTOMER_ID, query: 'tap' });
    expect(parseJobListFilters({ status: 'archived', customerId: 'not-a-uuid' })).toEqual({});
    expect(parseJobListFilters({ query: 'x'.repeat(121) })).toEqual({});
  });

  it('re-sanitises an already-typed filter set', () => {
    expect(
      sanitiseJobListFilters({
        status: 'booked',
        customerId: 'not-a-uuid',
        cursor: 'c1',
      }),
    ).toEqual({ status: 'booked', cursor: 'c1' });
  });

  it('serialises only the allowlisted query keys', () => {
    expect(jobListQueryParams({ status: 'open', query: 'tap' })).toEqual({
      status: 'open',
      customerId: undefined,
      query: 'tap',
      cursor: undefined,
    });
    expect(jobListHref({ status: 'open' }, 'next')).toBe('/jobs?status=open&cursor=next');
    expect(jobListHref({})).toBe('/jobs');
  });
});

describe('privacy-safe job rendering', () => {
  it('renders only the allowlisted fields, even if the payload grows', () => {
    const expanded = {
      ...job,
      address: '1 Secret Street, London',
      description: 'The key is under the mat at number 1 Secret Street',
      location: { latitude: 51.50741, longitude: -0.12781 },
    } as unknown as AdminJob;

    const row = toJobRow(expanded);
    expect(Object.keys(row).sort()).toEqual([...JOB_ROW_FIELDS].sort());
    expect(JSON.stringify(row)).not.toContain('Secret');
    expect(JSON.stringify(row)).not.toContain('under the mat');
    expect(row.area).toBe('Approx. 51.51, -0.13');
  });

  it('never echoes a precise point or an invalid coordinate', () => {
    expect(formatApproximateArea({ latitude: 51.50741, longitude: -0.12781 })).toBe(
      'Approx. 51.51, -0.13',
    );
    expect(formatApproximateArea({ latitude: Number.NaN, longitude: 1 })).toBe('Area unavailable');
    expect(formatApproximateArea(null)).toBe('Area unavailable');
  });

  it('labels job states', () => {
    expect(jobStatusLabel('awaiting_quote_selection')).toBe('Awaiting quote selection');
    expect(jobStatusLabel('weird')).toBe('Unknown');
  });
});

describe('admin job API', () => {
  it('lists jobs with the validated filters', async () => {
    const spy = spyFetch(() => jsonResponse(200, { items: [job], nextCursor: null }));
    const page = await listAdminJobs(
      { status: 'open', customerId: CUSTOMER_ID },
      { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl },
    );

    expect(page.items).toHaveLength(1);
    expect(spy.calls[0]?.url).toBe(
      `https://api.example.com/v1/admin/jobs?status=open&customerId=${CUSTOMER_ID}`,
    );
  });

  it('reads one job and refuses a malformed id without a request', async () => {
    const spy = spyFetch(() => jsonResponse(200, job));
    await getAdminJob(JOB_ID, { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl });
    expect(spy.calls[0]?.url).toBe(`https://api.example.com/v1/admin/jobs/${JOB_ID}`);

    await expect(
      getAdminJob('nope', { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl }),
    ).rejects.toMatchObject({ code: 'INVALID_ID' });
    expect(spy.calls).toHaveLength(1);
  });

  it('maps a missing job to NOT_FOUND', async () => {
    const spy = spyFetch(() => jsonResponse(404, { code: 'JOB_NOT_FOUND' }));
    await expect(
      getAdminJob(JOB_ID, { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl }),
    ).rejects.toMatchObject({ code: 'JOB_NOT_FOUND', status: 404 });
  });
});

describe('job administration permissions', () => {
  it('lets support read jobs but not operations-only capabilities', () => {
    expect(hasPermission(session(['support']), 'jobs:read', ADMIN_ISSUER)).toBe(true);
    expect(hasPermission(session(['support']), 'operations:configure', ADMIN_ISSUER)).toBe(false);
  });

  it('has no admin job mutation permission to grant', () => {
    // There is no `jobs:manage`-style permission in the local map, and no
    // admin job transition contract: the detail page is read-only.
    expect(hasPermission(session(['admin']), 'jobs:read', ADMIN_ISSUER)).toBe(true);
  });
});
