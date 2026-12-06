import { describe, expect, it, vi } from 'vitest';

import {
  DEVICE_ID_KEY,
  TOKEN_KEY,
  createMemoryPushStorage,
  createPushRegistration,
  errorCode,
  type PushDeviceClient,
  type PushRegistrar,
} from '../src/notifications/index.js';
import {
  NotificationApiError,
  resolveNotificationLink,
  setChannel,
  settingsErrorMessage,
  toSettingsView,
  type NotificationPreferencesClient,
  type NotificationPreferencesDto,
} from '../src/features/notifications/index.js';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'ExponentPushToken[abcdefghijklmnopqrstuv]';
const BOOKING_LINK = '/bookings/22222222-2222-4222-8222-222222222222';

function registrar(overrides: Partial<PushRegistrar> = {}): PushRegistrar {
  return {
    getPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    getDeviceToken: async () => TOKEN,
    ...overrides,
  };
}

function deviceClient(overrides: Partial<PushDeviceClient> = {}): PushDeviceClient {
  return {
    registerDevice: vi.fn(async (id: string) => ({ id, version: 1 })),
    unregisterDevice: vi.fn(async () => undefined),
    ...overrides,
  };
}

function build(overrides: {
  registrar?: PushRegistrar;
  client?: PushDeviceClient;
  storage?: ReturnType<typeof createMemoryPushStorage>;
} = {}) {
  const client = overrides.client ?? deviceClient();
  const storage = overrides.storage ?? createMemoryPushStorage();
  const registration = createPushRegistration({
    registrar: overrides.registrar ?? registrar(),
    client,
    storage,
    platform: 'ios',
    appVersion: '1.4.0',
    newDeviceId: () => DEVICE_ID,
  });
  return { registration, client, storage };
}

describe('push registration', () => {
  it('registers once with the generated device id and persists it', async () => {
    const { registration, client, storage } = build();
    const result = await registration.register();

    expect(result).toEqual({ status: 'registered', deviceId: DEVICE_ID, code: null });
    expect(client.registerDevice).toHaveBeenCalledWith(DEVICE_ID, {
      platform: 'ios',
      token: TOKEN,
      appVersion: '1.4.0',
    });
    expect(await storage.get(DEVICE_ID_KEY)).toBe(DEVICE_ID);
    expect(await storage.get(TOKEN_KEY)).toBe(TOKEN);
  });

  it('asks once when permission is undetermined', async () => {
    const requestPermission = vi.fn(async () => 'granted' as const);
    const { registration, client } = build({
      registrar: registrar({ getPermission: async () => 'undetermined', requestPermission }),
    });
    await registration.register();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(client.registerDevice).toHaveBeenCalledTimes(1);
  });

  it('never calls the API when permission is denied', async () => {
    const { registration, client } = build({
      registrar: registrar({ getPermission: async () => 'denied' }),
    });
    expect(await registration.register()).toEqual({ status: 'denied', deviceId: null, code: null });
    expect(client.registerDevice).not.toHaveBeenCalled();
  });

  it('reports unavailable when the device has no token', async () => {
    const { registration, client } = build({
      registrar: registrar({ getDeviceToken: async () => null }),
    });
    expect((await registration.register()).status).toBe('unavailable');
    expect(client.registerDevice).not.toHaveBeenCalled();
  });

  it('reports a token owned by another account as a conflict', async () => {
    const { registration } = build({
      client: deviceClient({
        registerDevice: async () => {
          throw Object.assign(new Error('conflict'), { code: 'DEVICE_TOKEN_CONFLICT' });
        },
      }),
    });
    expect(await registration.register()).toEqual({
      status: 'conflict',
      deviceId: null,
      code: 'DEVICE_TOKEN_CONFLICT',
    });
  });

  it('re-registers a refreshed token against the same device row', async () => {
    const storage = createMemoryPushStorage();
    await storage.set(DEVICE_ID_KEY, DEVICE_ID);
    const { registration, client } = build({ storage });

    await registration.register();
    await registration.refreshToken('ExponentPushToken[rotated]');

    expect(client.registerDevice).toHaveBeenNthCalledWith(1, DEVICE_ID, expect.objectContaining({ token: TOKEN }));
    expect(client.registerDevice).toHaveBeenNthCalledWith(
      2,
      DEVICE_ID,
      expect.objectContaining({ token: 'ExponentPushToken[rotated]' }),
    );
    expect(await storage.get(TOKEN_KEY)).toBe('ExponentPushToken[rotated]');
  });

  it('removes the device on logout and clears local state even if the API fails', async () => {
    const storage = createMemoryPushStorage();
    await storage.set(DEVICE_ID_KEY, DEVICE_ID);
    await storage.set(TOKEN_KEY, TOKEN);
    const unregisterDevice = vi.fn(async () => {
      throw new Error('offline');
    });
    const { registration } = build({ storage, client: deviceClient({ unregisterDevice }) });

    await registration.clear();

    expect(unregisterDevice).toHaveBeenCalledWith(DEVICE_ID);
    expect(await storage.get(DEVICE_ID_KEY)).toBeNull();
    expect(await storage.get(TOKEN_KEY)).toBeNull();
  });

  it('does not treat an arbitrary error message as a code', () => {
    expect(errorCode({ code: 'DEVICE_TOKEN_CONFLICT' })).toBe('DEVICE_TOKEN_CONFLICT');
    expect(errorCode(new Error('token=ExponentPushToken[abc]'))).toBeNull();
    expect(errorCode('nope')).toBeNull();
  });
});

function preferences(overrides: Partial<NotificationPreferencesDto> = {}): NotificationPreferencesDto {
  return {
    pushEnabled: true,
    emailEnabled: true,
    marketingEnabled: false,
    quietHours: null,
    updatedAt: '2026-03-01T10:00:00.000Z',
    version: 42,
    ...overrides,
  };
}

describe('notification settings', () => {
  it('sends the current version and only the changed channel', async () => {
    const updatePreferences = vi.fn(async () => preferences({ emailEnabled: false, version: 43 }));
    const client = { getPreferences: vi.fn(), updatePreferences } as unknown as NotificationPreferencesClient;

    const next = await setChannel(client, preferences(), 'email', false);

    expect(updatePreferences).toHaveBeenCalledWith({ version: 42, emailEnabled: false });
    expect(next.version).toBe(43);
  });

  it('formats the view without exposing storage fields', () => {
    const view = toSettingsView(preferences());
    expect(view.updatedLabel).toBe('2026-03-01');
    expect(Object.keys(view).sort()).toEqual(['emailEnabled', 'pushEnabled', 'updatedLabel', 'version']);
  });

  it('maps a stale version to a reload message', () => {
    expect(settingsErrorMessage('STALE_VERSION')).toMatch(/another device/);
  });

  it('never echoes an unknown error code', () => {
    expect(settingsErrorMessage('SOME_PROVIDER_INTERNAL')).toBe('Something went wrong. Try again.');
  });

  it('carries only a code and status from a failed request', () => {
    const error = new NotificationApiError('STALE_VERSION', 409);
    expect(error.message).toBe('STALE_VERSION');
    expect(error.status).toBe(409);
  });
});

describe('notification deep links', () => {
  it('opens an allowlisted booking for a signed-in user', () => {
    expect(resolveNotificationLink(BOOKING_LINK, { isAuthenticated: true })).toEqual({ path: BOOKING_LINK });
  });

  it('requires a session for a protected destination', () => {
    expect(resolveNotificationLink(BOOKING_LINK, { isAuthenticated: false })).toBeNull();
  });

  it('always allows the settings destination', () => {
    expect(resolveNotificationLink('/settings/notifications', { isAuthenticated: false })).toEqual({
      path: '/settings/notifications',
    });
  });

  it('rejects external, unknown and traversal links', () => {
    for (const link of [
      'https://evil.example/bookings/22222222-2222-4222-8222-222222222222',
      '//evil.example',
      'javascript:alert(1)',
      '/admin/users',
      '/bookings/../../admin',
      `${BOOKING_LINK}?role=admin`,
      undefined,
    ]) {
      expect(resolveNotificationLink(link, { isAuthenticated: true })).toBeNull();
    }
  });
});
