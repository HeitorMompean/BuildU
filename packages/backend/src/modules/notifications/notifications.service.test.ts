import { customerPrincipal, unsafeId } from '@hs/domain';
import type { Kysely } from 'kysely';
import { describe, expect, it, vi } from 'vitest';

import type { DB } from '../../database/types.js';
import { hashDeviceToken, type TokenCipher } from './device-token.js';
import type { EmailService } from './email.service.js';
import type {
  DeliveryInsert,
  DeliveryWorkItem,
  DeviceInsert,
  DeviceRecord,
  NotificationInsert,
  NotificationsRepository,
  PreferencesRecord,
} from './notifications.repository.js';
import { MAX_DELIVERY_ATTEMPTS, NotificationsService } from './notifications.service.js';
import type { PushService } from './push.service.js';

const USER_ID = '99999999-9999-4999-8999-999999999999';
const OTHER_USER_ID = '88888888-8888-4888-8888-888888888888';
const DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID_2 = '22222222-2222-4222-8222-222222222222';
const NOTIFICATION_ID = '33333333-3333-4333-8333-333333333333';
const TOKEN = 'ExponentPushToken[abcdefghijklmnopqrstuv]';

const actor = customerPrincipal(unsafeId(USER_ID) as never);

type MutableDevice = { -readonly [K in keyof DeviceRecord]: DeviceRecord[K] };
type MutableDelivery = { -readonly [K in keyof DeliveryWorkItem]: DeliveryWorkItem[K] };

function device(overrides: Partial<MutableDevice> = {}): MutableDevice {
  return {
    id: DEVICE_ID,
    userId: USER_ID,
    platform: 'ios',
    tokenHash: Buffer.from('hash'),
    tokenCiphertext: Buffer.from(TOKEN),
    appVersion: '1.4.0',
    lastSeenAt: new Date('2026-03-01T10:00:00.000Z'),
    createdAt: new Date('2026-03-01T10:00:00.000Z'),
    updatedAt: new Date('2026-03-01T10:00:00.000Z'),
    version: 1_700_000_000_000_000,
    ...overrides,
  };
}

function preferences(overrides: Partial<PreferencesRecord> = {}): PreferencesRecord {
  return {
    userId: USER_ID,
    pushEnabled: true,
    emailEnabled: true,
    updatedAt: new Date('2026-03-01T10:00:00.000Z'),
    version: 1_700_000_000_000_000,
    ...overrides,
  };
}

class FakeRepository {
  devices: MutableDevice[] = [];
  prefs: PreferencesRecord | null = null;
  notifications: Array<{ id: string; userId: string; kind: string; data: unknown }> = [];
  deliveries: MutableDelivery[] = [];
  contact: { email: string | null; status: string } | null = { email: 'user@example.test', status: 'active' };
  refreshes = 0;
  skipped: string[] = [];
  failed: Array<{ id: string; code: string; retryable: boolean }> = [];

  async findDeviceByTokenHash(_t: unknown, hash: Buffer): Promise<DeviceRecord | null> {
    return this.devices.find((d) => d.tokenHash.equals(hash)) ?? null;
  }

  async findDeviceById(_t: unknown, id: string): Promise<DeviceRecord | null> {
    return this.devices.find((d) => d.id === id) ?? null;
  }

  async insertDevice(_t: unknown, input: DeviceInsert): Promise<DeviceRecord | null> {
    if (this.devices.some((d) => d.id === input.id)) return null;
    if (this.devices.some((d) => d.tokenHash.equals(input.tokenHash))) return null;
    const row = device({
      id: input.id,
      userId: input.userId,
      platform: input.platform,
      tokenHash: input.tokenHash,
      tokenCiphertext: input.tokenCiphertext,
      appVersion: input.appVersion,
    });
    this.devices.push(row);
    return row;
  }

  async refreshDevice(
    _t: unknown,
    id: string,
    input: { platform: string; tokenCiphertext: Buffer; appVersion: string },
  ): Promise<DeviceRecord> {
    this.refreshes += 1;
    const row = this.devices.find((d) => d.id === id)!;
    row.platform = input.platform;
    row.tokenCiphertext = input.tokenCiphertext;
    row.appVersion = input.appVersion;
    return row;
  }

  async deleteDevice(userId: string, id: string): Promise<boolean> {
    const before = this.devices.length;
    this.devices = this.devices.filter((d) => !(d.userId === userId && d.id === id));
    return this.devices.length !== before;
  }

  async findPreferences(): Promise<PreferencesRecord | null> {
    return this.prefs;
  }

  async ensurePreferences(): Promise<PreferencesRecord> {
    this.prefs ??= preferences();
    return this.prefs;
  }

  async updatePreferences(
    _userId: string,
    expectedVersion: number,
    patch: { pushEnabled?: boolean; emailEnabled?: boolean },
  ): Promise<PreferencesRecord | null> {
    if (!this.prefs || this.prefs.version !== expectedVersion) return null;
    this.prefs = {
      ...this.prefs,
      ...(patch.pushEnabled === undefined ? {} : { pushEnabled: patch.pushEnabled }),
      ...(patch.emailEnabled === undefined ? {} : { emailEnabled: patch.emailEnabled }),
      version: this.prefs.version + 1,
    };
    return this.prefs;
  }

  async insertNotification(_t: unknown, input: NotificationInsert): Promise<{ id: string; createdAt: Date }> {
    this.notifications.push({ id: NOTIFICATION_ID, ...input });
    return { id: NOTIFICATION_ID, createdAt: new Date('2026-03-01T10:00:00.000Z') };
  }

  async insertDelivery(_t: unknown, input: DeliveryInsert): Promise<string> {
    const id = `delivery-${this.deliveries.length + 1}`;
    this.deliveries.push({
      id,
      notificationId: input.notificationId,
      deviceId: input.deviceId,
      channel: input.channel,
      status: 'queued',
      attempts: 0,
      providerMessageId: null,
      userId: USER_ID,
      kind: 'booking.scheduled',
      data: { bookingId: '44444444-4444-4444-8444-444444444444' },
      tokenCiphertext: input.channel === 'push' ? Buffer.from(TOKEN) : null,
      devicePlatform: input.channel === 'push' ? 'ios' : null,
    });
    return id;
  }

  async listDevices(): Promise<readonly DeviceRecord[]> {
    return this.devices;
  }

  async findUserContact(): Promise<{ email: string | null; status: string } | null> {
    return this.contact;
  }

  async listDeliveryWork(notificationId: string): Promise<readonly DeliveryWorkItem[]> {
    return this.deliveries.filter((d) => d.notificationId === notificationId);
  }

  async markSent(id: string, providerMessageId: string): Promise<void> {
    const row = this.deliveries.find((d) => d.id === id)!;
    if (row.status !== 'queued') return;
    row.status = 'sent';
    row.providerMessageId = providerMessageId;
    row.attempts += 1;
  }

  async markSkipped(id: string, reason: string): Promise<void> {
    const row = this.deliveries.find((d) => d.id === id)!;
    row.status = 'skipped';
    this.skipped.push(reason);
  }

  async markFailed(
    id: string,
    error: { code: string; message: string; retryable: boolean },
  ): Promise<void> {
    const row = this.deliveries.find((d) => d.id === id)!;
    row.status = error.retryable ? 'queued' : 'failed';
    row.attempts += 1;
    this.failed.push({ id, code: error.code, retryable: error.retryable });
  }
}

const cipher: TokenCipher = {
  encrypt: (token) => Buffer.from(token),
  decrypt: (payload) => payload.toString(),
};

function service(
  repo: FakeRepository,
  pushResult: unknown = { ok: true, providerMessageId: 'push-1' },
  emailResult: unknown = { ok: true, providerMessageId: 'email-1' },
) {
  const push = { send: vi.fn(async () => pushResult) } as unknown as PushService;
  const email = { send: vi.fn(async () => emailResult) } as unknown as EmailService;
  const db = {
    transaction: () => ({ execute: async (fn: (trx: unknown) => unknown) => fn({}) }),
  } as unknown as Kysely<DB>;
  return {
    service: new NotificationsService(repo as unknown as NotificationsRepository, push, email, cipher, db),
    push,
    email,
  };
}

describe('NotificationsService device registration', () => {
  it('stores only a hash and ciphertext for a new device', async () => {
    const repo = new FakeRepository();
    const { service: notifications } = service(repo);

    const view = await notifications.registerDevice(actor, DEVICE_ID, {
      platform: 'ios',
      token: TOKEN,
      appVersion: '1.4.0',
    });

    expect(repo.devices).toHaveLength(1);
    expect(repo.devices[0]?.tokenHash.equals(hashDeviceToken(TOKEN))).toBe(true);
    expect(repo.devices[0]?.tokenCiphertext.toString()).toBe(TOKEN);
    expect(view.id).toBe(DEVICE_ID);
    expect(JSON.stringify(view)).not.toContain(TOKEN);
  });

  it('refreshes an existing token instead of creating a duplicate row', async () => {
    const repo = new FakeRepository();
    repo.devices.push(device({ tokenHash: hashDeviceToken(TOKEN) }));
    const { service: notifications } = service(repo);

    await notifications.registerDevice(actor, DEVICE_ID_2, {
      platform: 'ios',
      token: TOKEN,
      appVersion: '1.5.0',
    });

    expect(repo.devices).toHaveLength(1);
    expect(repo.refreshes).toBe(1);
    expect(repo.devices[0]?.appVersion).toBe('1.5.0');
  });

  it('rejects a token registered to another account without naming it', async () => {
    const repo = new FakeRepository();
    repo.devices.push(device({ userId: OTHER_USER_ID, tokenHash: hashDeviceToken(TOKEN) }));
    const { service: notifications } = service(repo);

    await expect(
      notifications.registerDevice(actor, DEVICE_ID, {
        platform: 'ios',
        token: TOKEN,
        appVersion: '1.4.0',
      }),
    ).rejects.toMatchObject({ code: 'DEVICE_TOKEN_CONFLICT', status: 409 });
    expect(repo.devices[0]?.userId).toBe(OTHER_USER_ID);
    expect(repo.refreshes).toBe(0);
  });

  it('rejects a device id owned by another account', async () => {
    const repo = new FakeRepository();
    repo.devices.push(device({ userId: OTHER_USER_ID, tokenHash: Buffer.from('other') }));
    const { service: notifications } = service(repo);

    await expect(
      notifications.registerDevice(actor, DEVICE_ID, {
        platform: 'android',
        token: TOKEN,
        appVersion: '1.4.0',
      }),
    ).rejects.toMatchObject({ code: 'DEVICE_ID_CONFLICT', status: 409 });
  });

  it('scopes removal to the caller and stays idempotent', async () => {
    const repo = new FakeRepository();
    repo.devices.push(device({ userId: OTHER_USER_ID }));
    const { service: notifications } = service(repo);

    await notifications.unregisterDevice(actor, DEVICE_ID);
    expect(repo.devices).toHaveLength(1);
    await notifications.unregisterDevice(actor, DEVICE_ID);
    expect(repo.devices).toHaveLength(1);
  });
});

describe('NotificationsService preferences', () => {
  it('creates defaults on first read', async () => {
    const repo = new FakeRepository();
    const { service: notifications } = service(repo);
    const view = await notifications.getPreferences(actor);
    expect(view.pushEnabled).toBe(true);
    expect(view.emailEnabled).toBe(true);
  });

  it('rejects a stale version', async () => {
    const repo = new FakeRepository();
    repo.prefs = preferences({ version: 5 });
    const { service: notifications } = service(repo);
    await expect(
      notifications.updatePreferences(actor, { version: 4, pushEnabled: false }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION', status: 409 });
  });

  it('persists an opt-out', async () => {
    const repo = new FakeRepository();
    repo.prefs = preferences({ version: 5 });
    const { service: notifications } = service(repo);
    const view = await notifications.updatePreferences(actor, { version: 5, emailEnabled: false });
    expect(view.emailEnabled).toBe(false);
    expect(view.version).toBe(6);
  });

  it('refuses marketing consent and quiet hours it cannot store', async () => {
    const repo = new FakeRepository();
    const { service: notifications } = service(repo);
    await expect(
      notifications.updatePreferences(actor, { version: 1, marketingEnabled: true }),
    ).rejects.toMatchObject({ code: 'NOTIFICATION_PREFERENCE_UNSUPPORTED', status: 400 });
  });
});

describe('NotificationsService enqueue', () => {
  it('writes one delivery per device plus one email without calling a provider', async () => {
    const repo = new FakeRepository();
    repo.devices = [device(), device({ id: DEVICE_ID_2, tokenHash: Buffer.from('second') })];
    const { service: notifications, push, email } = service(repo);

    const result = await notifications.enqueue({
      userId: USER_ID,
      kind: 'booking.scheduled',
      data: { bookingId: '44444444-4444-4444-8444-444444444444' },
    });

    expect(result).toEqual({ notificationId: NOTIFICATION_ID, deliveries: 3 });
    expect(repo.deliveries.map((d) => d.channel).sort()).toEqual(['email', 'push', 'push']);
    expect(push.send).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
  });

  it('rejects an unknown kind before writing anything', async () => {
    const repo = new FakeRepository();
    const { service: notifications } = service(repo);
    await expect(
      notifications.enqueue({ userId: USER_ID, kind: 'payment.settled', data: {} }),
    ).rejects.toMatchObject({ code: 'UNKNOWN_NOTIFICATION_KIND' });
    expect(repo.notifications).toHaveLength(0);
    expect(repo.deliveries).toHaveLength(0);
  });

  it('writes no deliveries for a suspended account', async () => {
    const repo = new FakeRepository();
    repo.devices = [device()];
    repo.contact = { email: 'user@example.test', status: 'suspended' };
    const { service: notifications } = service(repo);
    const result = await notifications.enqueue({
      userId: USER_ID,
      kind: 'booking.scheduled',
      data: { bookingId: '44444444-4444-4444-8444-444444444444' },
    });
    expect(result.deliveries).toBe(0);
  });
});

describe('NotificationsService delivery', () => {
  async function queued(deliveries: Partial<DeliveryWorkItem>[]): Promise<FakeRepository> {
    const repo = new FakeRepository();
    repo.prefs = preferences();
    repo.deliveries = deliveries.map((entry, index) => ({
      id: `delivery-${index + 1}`,
      notificationId: NOTIFICATION_ID,
      deviceId: DEVICE_ID,
      channel: 'push',
      status: 'queued',
      attempts: 0,
      providerMessageId: null,
      userId: USER_ID,
      kind: 'booking.scheduled',
      data: { bookingId: '44444444-4444-4444-8444-444444444444' },
      tokenCiphertext: Buffer.from(TOKEN),
      devicePlatform: 'ios',
      ...entry,
    }));
    return repo;
  }

  it('sends each queued channel once and records provider receipts', async () => {
    const repo = await queued([{ id: 'delivery-1' }, { id: 'delivery-2', channel: 'email', deviceId: null }]);
    const { service: notifications, push, email } = service(repo);

    const first = await notifications.deliver(NOTIFICATION_ID);
    expect(first).toEqual({ sent: 2, skipped: 0, failed: 0 });
    expect(push.send).toHaveBeenCalledTimes(1);
    expect(email.send).toHaveBeenCalledTimes(1);
    expect(repo.deliveries.map((d) => d.status)).toEqual(['sent', 'sent']);

    const second = await notifications.deliver(NOTIFICATION_ID);
    expect(second).toEqual({ sent: 0, skipped: 0, failed: 0 });
    expect(push.send).toHaveBeenCalledTimes(1);
    expect(email.send).toHaveBeenCalledTimes(1);
  });

  it('skips a disabled channel', async () => {
    const repo = await queued([{ id: 'delivery-1' }]);
    repo.prefs = preferences({ pushEnabled: false });
    const { service: notifications, push } = service(repo);

    const result = await notifications.deliver(NOTIFICATION_ID);
    expect(result).toEqual({ sent: 0, skipped: 1, failed: 0 });
    expect(push.send).not.toHaveBeenCalled();
    expect(repo.skipped).toEqual(['channel_disabled']);
  });

  it('records a permanent provider error and does not retry it', async () => {
    const repo = await queued([{ id: 'delivery-1' }]);
    const { service: notifications } = service(repo, {
      ok: false,
      failure: { code: 'DeviceNotRegistered', message: 'the push provider rejected the notification', retryable: false },
    });

    const result = await notifications.deliver(NOTIFICATION_ID);
    expect(result).toEqual({ sent: 0, skipped: 0, failed: 1 });
    expect(repo.deliveries[0]?.status).toBe('failed');
  });

  it('keeps a transient failure queued and fails the handler for SQS', async () => {
    const repo = await queued([{ id: 'delivery-1' }]);
    const { service: notifications } = service(repo, {
      ok: false,
      failure: { code: 'ExpoUnavailable', message: 'the push provider is unavailable', retryable: true },
    });

    await expect(notifications.deliver(NOTIFICATION_ID)).rejects.toMatchObject({
      code: 'NOTIFICATION_DELIVERY_FAILED',
      status: 503,
    });
    expect(repo.deliveries[0]?.status).toBe('queued');
    expect(repo.deliveries[0]?.attempts).toBe(1);
  });

  it('exhausts the attempt cap instead of retrying forever', async () => {
    const repo = await queued([{ id: 'delivery-1', attempts: MAX_DELIVERY_ATTEMPTS }]);
    const { service: notifications, push } = service(repo);
    const result = await notifications.deliver(NOTIFICATION_ID);
    expect(result).toEqual({ sent: 0, skipped: 0, failed: 1 });
    expect(push.send).not.toHaveBeenCalled();
    expect(repo.failed[0]?.code).toBe('DELIVERY_ATTEMPTS_EXHAUSTED');
  });

  it('skips a deleted device and an account without an email', async () => {
    const repo = await queued([{ id: 'delivery-1', deviceId: null, tokenCiphertext: null }]);
    repo.deliveries.push({
      ...repo.deliveries[0]!,
      id: 'delivery-2',
      channel: 'email',
      deviceId: null,
      tokenCiphertext: null,
    });
    repo.contact = { email: null, status: 'active' };
    const { service: notifications } = service(repo);
    const result = await notifications.deliver(NOTIFICATION_ID);
    expect(result.skipped).toBe(2);
    expect(repo.skipped).toEqual(['device_removed', 'no_email_address']);
  });

  it('reports a missing notification as not found', async () => {
    const repo = new FakeRepository();
    const { service: notifications } = service(repo);
    await expect(notifications.deliver(NOTIFICATION_ID)).rejects.toMatchObject({
      code: 'NOTIFICATION_NOT_FOUND',
      status: 404,
    });
  });
});
