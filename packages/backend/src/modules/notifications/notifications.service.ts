import { Inject, Injectable } from '@nestjs/common';
import type { Kysely, Transaction } from 'kysely';
import type { Principal } from '@hs/domain';

import { AppError } from '../../common/errors/app-error.js';
import { withTransaction } from '../../database/transaction.js';
import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';
import {
  AesGcmTokenCipher,
  hashDeviceToken,
  TOKEN_CIPHER,
  type TokenCipher,
} from './device-token.js';
import type {
  RegisterDeviceDto,
  UpdateNotificationPreferencesDto,
} from './dto/notifications.dto.js';
import { EmailService } from './email.service.js';
import { renderNotification } from './notification-content.js';
import {
  NotificationsRepository,
  type DeliveryChannel,
  type DeliveryWorkItem,
  type DeviceRecord,
  type PreferencesRecord,
} from './notifications.repository.js';
import { PushService } from './push.service.js';
import type { ProviderFailure } from './provider-result.js';

export const MAX_DELIVERY_ATTEMPTS = 5;

export interface NotificationDeviceView {
  readonly id: string;
  readonly platform: 'ios' | 'android' | 'web';
  readonly appVersion: string;
  readonly registeredAt: string;
  readonly version: number;
}

export interface NotificationPreferencesView {
  readonly pushEnabled: boolean;
  readonly emailEnabled: boolean;
  /**
   * Marketing consent lives in `consents` (CONTRACTS/DB), not in
   * `notification_preferences`, and quiet hours have no columns at all.
   * Both are reported as unset rather than silently invented; changing them is
   * rejected below.
   */
  readonly marketingEnabled: false;
  readonly quietHours: null;
  readonly updatedAt: string;
  readonly version: number;
}

/**
 * R09-M notifications.
 *
 * Delivery guarantees:
 * - `enqueue` writes the notification and its delivery rows in the caller's
 *   transaction. No provider call happens there, so a business transaction is
 *   never held open across an external request.
 * - Delivery is at-least-once. `sent`/`skipped` rows are terminal, so a
 *   redelivered event cannot produce a second logical send.
 * - Transient provider failures keep the row queued and the handler throws a
 *   503 so SQS redelivers; permanent ones are recorded and stop retrying.
 * - Every attempt is capped, so a permanently broken dependency ends in a
 *   recorded failure instead of a message that never leaves the queue.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly repo: NotificationsRepository,
    private readonly push: PushService,
    private readonly email: EmailService,
    @Inject(TOKEN_CIPHER) private readonly cipher: TokenCipher,
    @Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>,
  ) {}

  /** PUT /v1/notification-devices/{id}: register or refresh one device. */
  async registerDevice(
    actor: Principal,
    id: string,
    body: RegisterDeviceDto,
  ): Promise<NotificationDeviceView> {
    const userId = requireUserId(actor);
    if (body.platform !== 'ios' && body.platform !== 'android') {
      throw new AppError('INVALID_DEVICE_PLATFORM', 'platform must be ios or android', 400);
    }
    const tokenHash = hashDeviceToken(body.token);
    const tokenCiphertext = this.cipher.encrypt(body.token);

    const device = await withTransaction(this.db, async (trx) => {
      const existingToken = await this.repo.findDeviceByTokenHash(trx, tokenHash);
      if (existingToken) {
        // A token belongs to exactly one account. Re-registering the same
        // token for the same user is a refresh, including when the client
        // generated a new device id: one token is one physical device.
        if (existingToken.userId !== userId) throw deviceTokenConflict();
        return this.repo.refreshDevice(trx, existingToken.id, {
          platform: body.platform,
          tokenCiphertext,
          appVersion: body.appVersion,
        });
      }

      const inserted = await this.repo.insertDevice(trx, {
        id,
        userId,
        platform: body.platform,
        tokenHash,
        tokenCiphertext,
        appVersion: body.appVersion,
      });
      if (inserted) return inserted;

      // The insert lost a race or the id belongs to someone else. Re-read to
      // decide without disclosing who owns the conflicting row.
      const byId = await this.repo.findDeviceById(trx, id);
      if (byId && byId.userId !== userId) throw deviceIdConflict();
      if (byId) {
        return this.repo.refreshDevice(trx, byId.id, {
          platform: body.platform,
          tokenCiphertext,
          appVersion: body.appVersion,
        });
      }
      const raced = await this.repo.findDeviceByTokenHash(trx, tokenHash);
      if (raced && raced.userId === userId) {
        return this.repo.refreshDevice(trx, raced.id, {
          platform: body.platform,
          tokenCiphertext,
          appVersion: body.appVersion,
        });
      }
      throw deviceTokenConflict();
    });

    return toDeviceView(device);
  }

  /** DELETE /v1/notification-devices/{id}: idempotent and owner-scoped. */
  async unregisterDevice(actor: Principal, id: string): Promise<void> {
    const userId = requireUserId(actor);
    // A device that does not exist, or belongs to another account, is a no-op:
    // the response must not reveal whether the id exists elsewhere.
    await this.repo.deleteDevice(userId, id);
  }

  async getPreferences(actor: Principal): Promise<NotificationPreferencesView> {
    const userId = requireUserId(actor);
    return toPreferencesView(await this.repo.ensurePreferences(userId));
  }

  /**
   * PATCH /v1/notification-preferences. `marketingEnabled` and `quietHours`
   * are rejected when supplied: there is nowhere to persist them, and
   * pretending to save a marketing opt-in or quiet-hours window would be a
   * consent bug. They are reported as blockers for the DB leaseholder.
   */
  async updatePreferences(
    actor: Principal,
    body: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferencesView> {
    const userId = requireUserId(actor);
    if (body.marketingEnabled !== undefined || body.quietHours !== undefined) {
      throw new AppError(
        'NOTIFICATION_PREFERENCE_UNSUPPORTED',
        'marketing consent and quiet hours are not stored by this schema yet',
        400,
      );
    }
    if (body.pushEnabled === undefined && body.emailEnabled === undefined) {
      throw new AppError('NOTIFICATION_PREFERENCES_EMPTY', 'at least one preference is required', 400);
    }
    await this.repo.ensurePreferences(userId);
    const updated = await this.repo.updatePreferences(userId, body.version, {
      ...(body.pushEnabled === undefined ? {} : { pushEnabled: body.pushEnabled }),
      ...(body.emailEnabled === undefined ? {} : { emailEnabled: body.emailEnabled }),
    });
    if (!updated) {
      throw new AppError('STALE_VERSION', 'notification preferences changed since this view', 409);
    }
    return toPreferencesView(updated);
  }

  /**
   * Writes the notification and its delivery rows. Must be called with the
   * caller's transaction when it accompanies a business change; the provider
   * side effect happens later, from the consumer.
   */
  async enqueue(
    input: {
      readonly userId: string;
      readonly kind: string;
      readonly data: Readonly<Record<string, unknown>>;
    },
    trx?: Transaction<DB>,
  ): Promise<{ notificationId: string; deliveries: number }> {
    // Validate the template before writing anything: an unknown kind is a
    // producer bug and must not create an undeliverable notification.
    renderNotification(input.kind, input.data);

    const write = async (tx: Transaction<DB>): Promise<{ notificationId: string; deliveries: number }> => {
      const notification = await this.repo.insertNotification(tx, input);
      const contact = await this.repo.findUserContact(input.userId);
      if (!contact || contact.status !== 'active') {
        return { notificationId: notification.id, deliveries: 0 };
      }
      const devices = await this.repo.listDevices(input.userId, tx);
      let deliveries = 0;
      for (const device of devices) {
        await this.repo.insertDelivery(tx, {
          notificationId: notification.id,
          deviceId: device.id,
          channel: 'push',
        });
        deliveries += 1;
      }
      if (contact.email) {
        await this.repo.insertDelivery(tx, {
          notificationId: notification.id,
          deviceId: null,
          channel: 'email',
        });
        deliveries += 1;
      }
      return { notificationId: notification.id, deliveries };
    };

    return trx ? write(trx) : withTransaction(this.db, write);
  }

  /**
   * Sends every queued delivery for a notification. Safe to run twice: only
   * rows still `queued` are attempted, so already-sent channels are untouched.
   */
  async deliver(notificationId: string): Promise<{ sent: number; skipped: number; failed: number }> {
    const items = await this.repo.listDeliveryWork(notificationId);
    if (items.length === 0) {
      throw new AppError('NOTIFICATION_NOT_FOUND', 'no deliveries exist for this notification', 404);
    }
    const userId = items[0]!.userId;
    const preferences = await this.repo.findPreferences(userId);
    const contact = await this.repo.findUserContact(userId);
    const accountActive = contact?.status === 'active';

    let sent = 0;
    let skipped = 0;
    let failed = 0;
    let transient: ProviderFailure | null = null;

    for (const item of items) {
      if (item.status !== 'queued') continue;

      if (!accountActive) {
        await this.repo.markSkipped(item.id, 'account_inactive');
        skipped += 1;
        continue;
      }
      if (item.attempts >= MAX_DELIVERY_ATTEMPTS) {
        await this.repo.markFailed(item.id, {
          code: 'DELIVERY_ATTEMPTS_EXHAUSTED',
          message: 'the delivery exceeded its attempt cap',
          retryable: false,
        });
        failed += 1;
        continue;
      }
      if (!channelEnabled(item.channel, preferences)) {
        await this.repo.markSkipped(item.id, 'channel_disabled');
        skipped += 1;
        continue;
      }

      if (item.channel === 'push') {
        const outcome = await this.sendPush(item);
        if (outcome === 'sent') sent += 1;
        else if (outcome === 'skipped') skipped += 1;
        else if (outcome === 'failed') failed += 1;
        else transient = outcome;
        continue;
      }

      if (!contact?.email) {
        await this.repo.markSkipped(item.id, 'no_email_address');
        skipped += 1;
        continue;
      }
      const result = await this.email.send({
        to: contact.email,
        kind: item.kind,
        data: item.data,
        notificationId,
      });
      if (result.ok) {
        await this.repo.markSent(item.id, result.providerMessageId);
        sent += 1;
      } else {
        await this.repo.markFailed(item.id, result.failure);
        if (result.failure.retryable) transient = result.failure;
        else failed += 1;
      }
    }

    if (transient) {
      // A retryable provider failure must reach SQS, otherwise the message is
      // deleted and the delivery silently stays queued forever.
      throw new AppError(
        'NOTIFICATION_DELIVERY_FAILED',
        'a notification provider failed transiently; delivery will be retried',
        503,
      );
    }
    return { sent, skipped, failed };
  }

  private async sendPush(
    item: DeliveryWorkItem,
  ): Promise<'sent' | 'skipped' | 'failed' | ProviderFailure> {
    if (!item.deviceId || !item.tokenCiphertext) {
      await this.repo.markSkipped(item.id, 'device_removed');
      return 'skipped';
    }
    let token: string;
    try {
      token = this.cipher.decrypt(item.tokenCiphertext);
    } catch {
      // A token we cannot decrypt cannot be fixed by retrying.
      await this.repo.markFailed(item.id, {
        code: 'DEVICE_TOKEN_UNREADABLE',
        message: 'the stored device token could not be decrypted',
        retryable: false,
      });
      return 'failed';
    }
    const result = await this.push.send({
      token,
      kind: item.kind,
      data: item.data,
      notificationId: item.notificationId,
      deviceId: item.deviceId,
    });
    if (result.ok) {
      await this.repo.markSent(item.id, result.providerMessageId);
      return 'sent';
    }
    await this.repo.markFailed(item.id, result.failure);
    // Only a retryable failure stays queued; a permanent one is terminal.
    return result.failure.retryable ? result.failure : 'failed';
  }
}

function requireUserId(actor: Principal): string {
  if (actor.kind === 'system') {
    throw new AppError('FORBIDDEN_ACTOR', 'a system principal has no notification devices', 403);
  }
  return actor.userId;
}

function channelEnabled(channel: string, preferences: PreferencesRecord | null): boolean {
  const enabled = channel === 'push'
    ? preferences?.pushEnabled ?? true
    : preferences?.emailEnabled ?? true;
  return enabled;
}

function deviceTokenConflict(): AppError {
  return new AppError(
    'DEVICE_TOKEN_CONFLICT',
    'this push token is already registered to another account',
    409,
  );
}

function deviceIdConflict(): AppError {
  return new AppError('DEVICE_ID_CONFLICT', 'this device id is already registered', 409);
}

export function toDeviceView(device: DeviceRecord): NotificationDeviceView {
  return {
    id: device.id,
    platform: device.platform as 'ios' | 'android' | 'web',
    appVersion: device.appVersion ?? 'unknown',
    registeredAt: device.createdAt.toISOString(),
    version: device.version,
  };
}

export function toPreferencesView(preferences: PreferencesRecord): NotificationPreferencesView {
  return {
    pushEnabled: preferences.pushEnabled,
    emailEnabled: preferences.emailEnabled,
    marketingEnabled: false,
    quietHours: null,
    updatedAt: preferences.updatedAt.toISOString(),
    version: preferences.version,
  };
}

/** Default in-memory cipher for tests and local boot; see the module factory. */
export function defaultTokenCipher(env: NodeJS.ProcessEnv = process.env): TokenCipher {
  return AesGcmTokenCipher.fromEnv(env);
}

export type { DeliveryChannel };
