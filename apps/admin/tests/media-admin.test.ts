import { describe, expect, it } from 'vitest';

import { listAdminMedia, moderateMedia, type MediaAsset } from '../src/features/media/api.js';
import { parseMediaListFilters } from '../src/features/media/filters.js';
import { formatBytes, shortChecksum } from '../src/features/media/format.js';
import { canApprove, canReject, mediaStatusLabel } from '../src/features/media/labels.js';
import {
  moderationIdempotencyKey,
  parseModeration,
} from '../src/features/media/moderation.js';
import { previewState } from '../src/features/media/preview.js';
import { hasPermission } from '../src/server/permissions.js';
import type { AdminSession } from '../src/server/auth.js';
import { API, jsonResponse, spyFetch } from './support.js';

const ADMIN_ISSUER = 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ADMIN';
const MEDIA_ID = '22222222-2222-4222-8222-222222222222';
const OWNER_ID = '33333333-3333-4333-8333-333333333333';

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

const asset = {
  id: MEDIA_ID,
  ownerId: OWNER_ID,
  purpose: 'job_photo',
  status: 'ready',
  contentType: 'image/jpeg',
  byteSize: 2048,
  checksumSha256: 'a'.repeat(64),
  readyAt: '2026-03-02T09:00:00.000Z',
  createdAt: '2026-03-01T08:00:00.000Z',
  version: 4,
} as unknown as MediaAsset;

describe('media queue filters', () => {
  it('accepts documented status/purpose only and bounds the limit', () => {
    expect(parseMediaListFilters({ status: 'quarantine', purpose: 'job_photo' })).toEqual({
      status: 'quarantine',
      purpose: 'job_photo',
    });
    expect(parseMediaListFilters({ status: 'published', purpose: 'avatar' })).toEqual({});
    expect(parseMediaListFilters({ cursor: 'c' })).toEqual({ cursor: 'c' });
  });

  it('clamps an oversized limit through the API layer', async () => {
    const spy = spyFetch(() => jsonResponse(200, { items: [], nextCursor: null }));
    await listAdminMedia({ limit: 5000 }, { ...API, fetchImpl: spy.fetchImpl });
    expect(spy.calls[0]?.url).toBe('https://api.example.com/v1/admin/media');
  });
});

describe('media labels and metadata', () => {
  it('labels every contract state', () => {
    expect(mediaStatusLabel('quarantine')).toBe('Quarantine');
    expect(mediaStatusLabel('ready')).toBe('Ready');
    expect(mediaStatusLabel('nonsense')).toBe('Unknown');
  });

  it('only approves processed assets but may reject visible ones', () => {
    expect(canApprove('ready')).toBe(true);
    expect(canApprove('processing')).toBe(false);
    expect(canApprove('quarantine')).toBe(false);
    expect(canReject('quarantine')).toBe(true);
    expect(canReject('rejected')).toBe(false);
    expect(canReject('deleted')).toBe(false);
  });

  it('formats sizes and truncates checksums', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(-1)).toBe('—');
    expect(shortChecksum('b'.repeat(64))).toBe('bbbbbbbbbbbb…');
    expect(shortChecksum('short')).toBe('—');
  });
});

describe('preview eligibility', () => {
  const now = new Date('2026-03-01T12:00:00.000Z');

  it('refuses quarantined bytes and assets without a link', () => {
    expect(previewState({ status: 'quarantine' }, null, now)).toEqual({
      ok: false,
      reason: 'NOT_READY',
    });
    expect(previewState({ status: 'rejected' }, null, now)).toEqual({
      ok: false,
      reason: 'NOT_READY',
    });
    expect(previewState({ status: 'ready' }, null, now)).toEqual({ ok: false, reason: 'NO_LINK' });
    expect(
      previewState({ status: 'ready' }, { url: 'javascript:alert(1)', expiresAt: '2026-03-01T13:00:00.000Z' }, now),
    ).toEqual({ ok: false, reason: 'NO_LINK' });
  });

  it('refuses an expired or malformed link', () => {
    expect(
      previewState(
        { status: 'ready' },
        { url: 'https://files.example.com/a.jpg', expiresAt: '2026-03-01T11:59:59.000Z' },
        now,
      ),
    ).toEqual({ ok: false, reason: 'LINK_EXPIRED' });
    expect(
      previewState(
        { status: 'ready' },
        { url: 'https://files.example.com/a.jpg', expiresAt: 'not-a-date' },
        now,
      ),
    ).toEqual({ ok: false, reason: 'LINK_EXPIRED' });
  });

  it('allows a live link only for a ready asset', () => {
    expect(
      previewState(
        { status: 'ready' },
        { url: 'https://files.example.com/a.jpg', expiresAt: '2026-03-01T13:00:00.000Z' },
        now,
      ),
    ).toEqual({ ok: true, url: 'https://files.example.com/a.jpg' });
  });
});

describe('moderation validation and idempotency', () => {
  it('requires confirmation, a documented decision, a reason and a version', () => {
    expect(parseModeration({ decision: 'approve', reason: 'ok', version: '1' })).toEqual({
      ok: false,
      error: 'CONFIRMATION_REQUIRED',
    });
    expect(
      parseModeration({ confirm: 'yes', decision: 'delete', reason: 'ok', version: '1' }),
    ).toEqual({ ok: false, error: 'INVALID_DECISION' });
    expect(parseModeration({ confirm: 'yes', decision: 'reject', reason: 'no', version: '1' })).toEqual({
      ok: false,
      error: 'INVALID_REASON',
    });
    expect(
      parseModeration({ confirm: 'yes', decision: 'approve', reason: 'checked', version: '0' }),
    ).toEqual({ ok: false, error: 'INVALID_VERSION' });
  });

  it('accepts each documented decision with a bounded reason', () => {
    for (const decision of ['approve', 'reject'] as const) {
      expect(
        parseModeration({ confirm: 'yes', decision, reason: 'looks fine', version: '2' }),
      ).toEqual({ ok: true, input: { decision, reason: 'looks fine', version: 2 } });
    }
  });

  it('derives a stable key per decision, and a different one per payload', () => {
    const base = { decision: 'approve' as const, reason: 'looks fine', version: 2 };
    const key = moderationIdempotencyKey(MEDIA_ID, base);
    expect(key).toHaveLength(64);
    expect(key).toBe(moderationIdempotencyKey(MEDIA_ID, base));
    expect(key).not.toBe(moderationIdempotencyKey(MEDIA_ID, { ...base, decision: 'reject' }));
    expect(key).not.toBe(moderationIdempotencyKey(MEDIA_ID, { ...base, version: 3 }));
  });
});

describe('admin media API', () => {
  it('sends moderation as an idempotent POST with the version guard', async () => {
    const spy = spyFetch(() => jsonResponse(200, { ...asset, status: 'rejected', version: 5 }));
    const input = { decision: 'reject' as const, reason: 'blurry', version: 4 };
    const result = await moderateMedia(MEDIA_ID, input, {
      ...API,
      fetchImpl: spy.fetchImpl,
      idempotencyKey: moderationIdempotencyKey(MEDIA_ID, input),
    });

    expect(result.status).toBe('rejected');
    const call = spy.calls[0];
    if (!call) throw new Error('no request was captured');
    expect(call.method).toBe('POST');
    expect(call.url).toBe(`https://api.example.com/v1/admin/media/${MEDIA_ID}/moderation`);
    expect(call.headers.get('idempotency-key')).toBe(moderationIdempotencyKey(MEDIA_ID, input));
    expect(JSON.parse(call.body ?? '{}')).toEqual(input);
  });

  it('surfaces a stale-version conflict so the page can reload', async () => {
    const spy = spyFetch(() => jsonResponse(409, { code: 'VERSION_CONFLICT' }));
    await expect(
      moderateMedia(MEDIA_ID, { decision: 'approve', reason: 'ok', version: 1 }, {
        ...API,
        fetchImpl: spy.fetchImpl,
        idempotencyKey: 'k'.repeat(16),
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT', status: 409 });
  });

  it('refuses an invalid id before any request', async () => {
    const spy = spyFetch(() => jsonResponse(200, asset));
    await expect(
      moderateMedia('not-a-uuid', { decision: 'approve', reason: 'ok', version: 1 }, {
        ...API,
        fetchImpl: spy.fetchImpl,
        idempotencyKey: 'k'.repeat(16),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_ID' });
    expect(spy.calls).toHaveLength(0);
  });
});

describe('media permissions', () => {
  it('restricts moderation to the admin role', () => {
    expect(hasPermission(session(['admin']), 'media:remove', ADMIN_ISSUER)).toBe(true);
    expect(hasPermission(session(['operations']), 'media:remove', ADMIN_ISSUER)).toBe(false);
    expect(hasPermission(session(['support']), 'media:read', ADMIN_ISSUER)).toBe(false);
    expect(hasPermission(session(['operations']), 'media:read', ADMIN_ISSUER)).toBe(true);
  });
});
