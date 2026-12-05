import { describe, expect, it } from 'vitest';

import {
  getAdminUser,
  listAdminUsers,
  updateAdminUserStatus,
  type AdminUser,
} from '../src/features/users/api.js';
import { parseUserListFilters, userListHref } from '../src/features/users/filters.js';
import { userStatusLabel } from '../src/features/users/labels.js';
import {
  parseStatusChange,
  type StatusChangeResult,
} from '../src/features/users/status.js';
import { formatUtc } from '../src/features/users/shared/format.js';
import { hasPermission, permissionsForGroups } from '../src/server/permissions.js';
import type { AdminSession } from '../src/server/auth.js';
import { API, jsonResponse, spyFetch } from './support.js';

const ADMIN_ISSUER = 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ADMIN';
const USER_ID = '11111111-1111-4111-8111-111111111111';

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

const user: AdminUser = {
  id: USER_ID,
  email: 'ada@example.com',
  displayName: 'Ada',
  status: 'active',
  roles: ['customer'],
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-02T03:04:05.000Z',
  version: 3,
};

function parsed(form: Record<string, string>): StatusChangeResult {
  return parseStatusChange(form);
}

describe('user list filters', () => {
  it('keeps only recognised statuses and bounded values', () => {
    expect(parseUserListFilters({ status: 'active', query: ' ada ', cursor: 'c1' })).toEqual({
      status: 'active',
      query: 'ada',
      cursor: 'c1',
    });
    expect(parseUserListFilters({ status: 'root', query: 'x'.repeat(121), cursor: 'c' })).toEqual({
      cursor: 'c',
    });
    expect(parseUserListFilters({ status: ['suspended', 'active'] }).status).toBe('suspended');
  });

  it('builds first-page and next-page links without losing filters', () => {
    expect(userListHref({ status: 'active', query: 'ada' })).toBe('/users?status=active&query=ada');
    expect(userListHref({ status: 'active' }, 'next==')).toBe('/users?status=active&cursor=next%3D%3D');
    expect(userListHref({})).toBe('/users');
  });
});

describe('user status change validation', () => {
  it('requires an explicit confirmation', () => {
    expect(parsed({ status: 'suspended', reason: 'fraud', version: '2' })).toEqual({
      ok: false,
      error: 'CONFIRMATION_REQUIRED',
    });
  });

  it('accepts only suspend or reinstate, never deletion_requested', () => {
    expect(parsed({ confirm: 'yes', status: 'deletion_requested', reason: 'fraud', version: '2' })).toEqual({
      ok: false,
      error: 'INVALID_STATUS',
    });
  });

  it('bounds the reason and the version', () => {
    expect(parsed({ confirm: 'yes', status: 'suspended', reason: ' x ', version: '2' })).toEqual({
      ok: false,
      error: 'INVALID_REASON',
    });
    expect(
      parsed({ confirm: 'yes', status: 'suspended', reason: 'x'.repeat(501), version: '2' }),
    ).toEqual({ ok: false, error: 'INVALID_REASON' });
    expect(parsed({ confirm: 'yes', status: 'suspended', reason: 'fraud', version: '0' })).toEqual({
      ok: false,
      error: 'INVALID_VERSION',
    });
    expect(parsed({ confirm: 'yes', status: 'suspended', reason: 'fraud', version: 'x' })).toEqual({
      ok: false,
      error: 'INVALID_VERSION',
    });
  });

  it('accepts a valid suspension and trims the reason', () => {
    expect(parsed({ confirm: 'yes', status: 'suspended', reason: '  confirmed fraud  ', version: '2' })).toEqual({
      ok: true,
      input: { status: 'suspended', reason: 'confirmed fraud', version: 2 },
    });
  });
});

describe('admin user API', () => {
  it('lists accounts with only the validated filters', async () => {
    const spy = spyFetch(() => jsonResponse(200, { items: [user], nextCursor: null }));
    const page = await listAdminUsers(
      { status: 'active', query: 'ada' },
      { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl },
    );

    expect(page.items).toHaveLength(1);
    expect(spy.calls[0]?.method).toBe('GET');
    expect(spy.calls[0]?.url).toBe('https://api.example.com/v1/admin/users?status=active&query=ada');
  });

  it('refuses to request a malformed account id', async () => {
    const spy = spyFetch(() => jsonResponse(200, user));
    await expect(
      getAdminUser('../../me', { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl }),
    ).rejects.toMatchObject({ code: 'INVALID_ID' });
    expect(spy.calls).toHaveLength(0);
  });

  it('patches the status with the rendered version', async () => {
    const spy = spyFetch(() => jsonResponse(200, { ...user, status: 'suspended', version: 4 }));
    const updated = await updateAdminUserStatus(
      USER_ID,
      { status: 'suspended', reason: 'confirmed fraud', version: 3 },
      { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl },
    );

    expect(updated.version).toBe(4);
    expect(spy.calls[0]?.method).toBe('PATCH');
    expect(spy.calls[0]?.url).toBe(`https://api.example.com/v1/admin/users/${USER_ID}`);
    expect(JSON.parse(spy.calls[0]?.body ?? '{}')).toEqual({
      status: 'suspended',
      reason: 'confirmed fraud',
      version: 3,
    });
  });

  it('surfaces a duplicate submission as a version conflict', async () => {
    const spy = spyFetch(() => jsonResponse(409, { code: 'VERSION_CONFLICT' }));
    await expect(
      updateAdminUserStatus(
        USER_ID,
        { status: 'suspended', reason: 'confirmed fraud', version: 3 },
        { baseUrl: API.baseUrl, token: API.token, fetchImpl: spy.fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT', status: 409 });
  });
});

describe('user administration permissions', () => {
  it('lets support and operations read accounts but not suspend them', () => {
    for (const groups of [['support'], ['operations']]) {
      expect(hasPermission(session(groups), 'users:read', ADMIN_ISSUER)).toBe(true);
      expect(hasPermission(session(groups), 'users:suspend', ADMIN_ISSUER)).toBe(false);
    }
  });

  it('lets only the admin group suspend, and only from the admin pool', () => {
    expect(hasPermission(session(['admin']), 'users:suspend', ADMIN_ISSUER)).toBe(true);
    expect(permissionsForGroups(['admin'], { adminPool: false })).toEqual([]);
  });
});

describe('display helpers', () => {
  it('labels statuses and timestamps without leaking raw values', () => {
    expect(userStatusLabel('deletion_requested')).toBe('Deletion requested');
    expect(userStatusLabel('root')).toBe('Unknown');
    expect(formatUtc('2026-01-02T03:04:05.000Z')).toBe('2026-01-02 03:04 UTC');
    expect(formatUtc('not-a-date')).toBe('—');
  });
});
