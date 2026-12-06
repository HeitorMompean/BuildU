import { describe, expect, it } from 'vitest';

import { getAdminQuote, listAdminQuotes, type AdminQuote } from '../src/features/quotes/api.js';
import {
  parseQuoteListFilters,
  quoteListHref,
  QUOTE_STATUSES,
} from '../src/features/quotes/filters.js';
import { isTerminalQuoteStatus, quoteStatusLabel } from '../src/features/quotes/labels.js';
import { formatMinorUnits } from '../src/features/quotes/money.js';
import { hasPermission } from '../src/server/permissions.js';
import type { AdminSession } from '../src/server/auth.js';
import { API, jsonResponse, spyFetch } from './support.js';

const ADMIN_ISSUER = 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ADMIN';
const QUOTE_ID = '11111111-1111-4111-8111-111111111111';
const JOB_ID = '44444444-4444-4444-8444-444444444444';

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

const quote = {
  id: QUOTE_ID,
  jobId: JOB_ID,
  workerId: '33333333-3333-4333-8333-333333333333',
  status: 'expired',
  total: { amountMinor: '123456', currency: 'GBP' },
  submittedAt: '2026-03-00T00:00:00.000Z',
  createdAt: '2026-03-01T08:00:00.000Z',
  version: 3,
} as unknown as AdminQuote;

describe('quote list filters', () => {
  it('accepts only documented statuses and well-formed job ids', () => {
    expect(parseQuoteListFilters({ status: 'expired', jobId: JOB_ID })).toEqual({
      status: 'expired',
      jobId: JOB_ID,
    });
    expect(parseQuoteListFilters({ status: 'pending', jobId: 'not-a-uuid' })).toEqual({});
    expect(parseQuoteListFilters({ cursor: 'c' })).toEqual({ cursor: 'c' });
  });

  it('keeps filters when paging', () => {
    expect(quoteListHref({ status: 'superseded' }, 'next')).toBe(
      '/quotes?status=superseded&cursor=next',
    );
    expect(quoteListHref({})).toBe('/quotes');
  });

  it('has a label for every contract status', () => {
    for (const status of QUOTE_STATUSES) {
      expect(quoteStatusLabel(status)).not.toBe('Unknown');
    }
    expect(quoteStatusLabel('teleported')).toBe('Unknown');
  });

  it('marks only closed states as terminal', () => {
    expect(isTerminalQuoteStatus('expired')).toBe(true);
    expect(isTerminalQuoteStatus('superseded')).toBe(true);
    expect(isTerminalQuoteStatus('submitted')).toBe(false);
    expect(isTerminalQuoteStatus('accepted')).toBe(false);
  });
});

describe('exact money formatting', () => {
  it('formats integer minor units without floating point', () => {
    expect(formatMinorUnits('123456', 'GBP')).toBe('GBP 1,234.56');
    expect(formatMinorUnits('0', 'USD')).toBe('USD 0.00');
    expect(formatMinorUnits('5', 'USD')).toBe('USD 0.05');
    expect(formatMinorUnits('999999999999999', 'USD')).toBe('USD 9,999,999,999,999.99');
  });

  it('honours currencies with different exponents', () => {
    expect(formatMinorUnits('1000', 'JPY')).toBe('JPY 1,000');
    expect(formatMinorUnits('1234567', 'KWD')).toBe('KWD 1,234.567');
  });

  it('shows an em dash for malformed amounts and currencies', () => {
    expect(formatMinorUnits('12.34', 'GBP')).toBe('—');
    expect(formatMinorUnits('-1', 'GBP')).toBe('—');
    expect(formatMinorUnits('100', 'gbp')).toBe('—');
    expect(formatMinorUnits('1'.repeat(16), 'GBP')).toBe('—');
  });
});

describe('admin quote API', () => {
  it('requests the admin queue with bounded filters and the admin token', async () => {
    const spy = spyFetch(() =>
      jsonResponse(200, { items: [quote], nextCursor: 'cursor-2' }),
    );
    const page = await listAdminQuotes(
      { status: 'bogus' as never, jobId: JOB_ID, cursor: 'c1' },
      { ...API, fetchImpl: spy.fetchImpl },
    );

    expect(page.nextCursor).toBe('cursor-2');
    const call = spy.calls[0];
    if (!call) throw new Error('no request was captured');
    expect(call.method).toBe('GET');
    expect(call.url).toBe(`https://api.example.com/v1/admin/quotes?jobId=${JOB_ID}&cursor=c1`);
    expect(call.headers.get('authorization')).toBe('Bearer admin-token');
  });

  it('rejects an invalid quote id before any request', async () => {
    const spy = spyFetch(() => jsonResponse(200, quote));
    await expect(getAdminQuote('not-a-uuid', { ...API, fetchImpl: spy.fetchImpl })).rejects.toMatchObject({
      code: 'INVALID_ID',
    });
    expect(spy.calls).toHaveLength(0);
  });

  it('maps upstream failures to stable codes', async () => {
    const forbidden = spyFetch(() => jsonResponse(403, { message: 'nope' }));
    await expect(
      listAdminQuotes({}, { ...API, fetchImpl: forbidden.fetchImpl }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });

    const conflict = spyFetch(() => jsonResponse(409, { code: 'VERSION_CONFLICT' }));
    await expect(
      getAdminQuote(QUOTE_ID, { ...API, fetchImpl: conflict.fetchImpl }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT', status: 409 });
  });
});

describe('quote permissions', () => {
  it('grants quote reads to admin and operations but not support', () => {
    expect(hasPermission(session(['admin']), 'quotes:read', ADMIN_ISSUER)).toBe(true);
    expect(hasPermission(session(['operations']), 'quotes:read', ADMIN_ISSUER)).toBe(true);
    expect(hasPermission(session(['support']), 'quotes:read', ADMIN_ISSUER)).toBe(false);
  });
});
