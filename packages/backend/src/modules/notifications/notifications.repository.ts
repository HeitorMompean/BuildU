import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';

export type DevicePlatform = 'ios' | 'android' | 'web';
export type DeliveryChannel = 'push' | 'email';
export type DeviceDeliveryStatus = 'queued' | 'sent' | 'failed' | 'skipped';

export interface DeviceRecord {
  readonly id: string;
  readonly userId: string;
  readonly platform: string;
  readonly tokenHash: Buffer;
  readonly tokenCiphertext: Buffer;
  readonly appVersion: string | null;
  readonly lastSeenAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly version: number;
}

export interface PreferencesRecord {
  readonly userId: string;
  readonly pushEnabled: boolean;
  readonly emailEnabled: boolean;
  readonly updatedAt: Date;
  readonly version: number;
}

export interface DeviceInsert {
  readonly id: string;
  readonly userId: string;
  readonly platform: DevicePlatform;
  readonly tokenHash: Buffer;
  readonly tokenCiphertext: Buffer;
  readonly appVersion: string;
}

export interface NotificationInsert {
  readonly userId: string;
  readonly kind: string;
  readonly data: Readonly<Record<string, unknown>>;
}

export interface DeliveryInsert {
  readonly notificationId: string;
  readonly deviceId: string | null;
  readonly channel: DeliveryChannel;
}

/** A delivery joined with the notification and (for push) its device. */
export interface DeliveryWorkItem {
  readonly id: string;
  readonly notificationId: string;
  readonly deviceId: string | null;
  readonly channel: string;
  readonly status: string;
  readonly attempts: number;
  readonly providerMessageId: string | null;
  readonly userId: string;
  readonly kind: string;
  readonly data: unknown;
  readonly tokenCiphertext: Buffer | null;
  readonly devicePlatform: string | null;
}

/**
 * Version tokens are microsecond epoch values derived from `updated_at`.
 * Migrations `0011`/`0012` have no version column (DB lease), so the timestamp
 * is the only monotonic value available; microsecond precision makes an
 * accidental collision between two requests vanishingly unlikely while still
 * travelling as a plain integer in the DTOs.
 */
const VERSION_EXPRESSION = sql`floor(extract(epoch FROM updated_at) * 1000000)::bigint`;

const DEVICE_SELECT = sql`
  SELECT id,
         user_id AS "userId",
         platform,
         token_hash AS "tokenHash",
         token_ciphertext AS "tokenCiphertext",
         app_version AS "appVersion",
         last_seen_at AS "lastSeenAt",
         created_at AS "createdAt",
         updated_at AS "updatedAt",
         ${VERSION_EXPRESSION}::float8 AS version
  FROM notification_devices
`;

@Injectable()
export class NotificationsRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async findDeviceByTokenHash(
    executor: Kysely<DB> | Transaction<DB>,
    tokenHash: Buffer,
  ): Promise<DeviceRecord | null> {
    const result = await sql<DeviceRecord>`
      ${DEVICE_SELECT}
      WHERE token_hash = ${tokenHash}
    `.execute(executor);
    return result.rows[0] ?? null;
  }

  async findDeviceById(
    executor: Kysely<DB> | Transaction<DB>,
    id: string,
  ): Promise<DeviceRecord | null> {
    const result = await sql<DeviceRecord>`
      ${DEVICE_SELECT}
      WHERE id = ${id}
    `.execute(executor);
    return result.rows[0] ?? null;
  }

  async listDevices(
    userId: string,
    executor: Kysely<DB> | Transaction<DB> = this.db,
  ): Promise<readonly DeviceRecord[]> {
    const result = await sql<DeviceRecord>`
      ${DEVICE_SELECT}
      WHERE user_id = ${userId}
      ORDER BY created_at ASC, id ASC
    `.execute(executor);
    return result.rows;
  }

  async insertDevice(
    trx: Transaction<DB>,
    input: DeviceInsert,
  ): Promise<DeviceRecord | null> {
    // A unique conflict here means the id or the token hash is already taken.
    // The service re-reads to distinguish "same token, new row" from an
    // account mismatch instead of leaking which account holds the token.
    const result = await sql<DeviceRecord>`
      INSERT INTO notification_devices (
        id, user_id, platform, token_hash, token_ciphertext, app_version, last_seen_at
      )
      VALUES (
        ${input.id}, ${input.userId}, ${input.platform}, ${input.tokenHash},
        ${input.tokenCiphertext}, ${input.appVersion}, now()
      )
      ON CONFLICT DO NOTHING
      RETURNING id,
                user_id AS "userId",
                platform,
                token_hash AS "tokenHash",
                token_ciphertext AS "tokenCiphertext",
                app_version AS "appVersion",
                last_seen_at AS "lastSeenAt",
                created_at AS "createdAt",
                updated_at AS "updatedAt",
                ${VERSION_EXPRESSION}::float8 AS version
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async refreshDevice(
    trx: Transaction<DB>,
    id: string,
    input: { readonly platform: DevicePlatform; readonly tokenCiphertext: Buffer; readonly appVersion: string },
  ): Promise<DeviceRecord> {
    const result = await sql<DeviceRecord>`
      UPDATE notification_devices
      SET platform = ${input.platform},
          token_ciphertext = ${input.tokenCiphertext},
          app_version = ${input.appVersion},
          last_seen_at = now()
      WHERE id = ${id}
      RETURNING id,
                user_id AS "userId",
                platform,
                token_hash AS "tokenHash",
                token_ciphertext AS "tokenCiphertext",
                app_version AS "appVersion",
                last_seen_at AS "lastSeenAt",
                created_at AS "createdAt",
                updated_at AS "updatedAt",
                ${VERSION_EXPRESSION}::float8 AS version
    `.execute(trx);
    const row = result.rows[0];
    if (!row) throw new Error('device disappeared while refreshing');
    return row;
  }

  /** Deletion is scoped by user id: another account's device is unreachable. */
  async deleteDevice(userId: string, id: string): Promise<boolean> {
    const result = await sql<{ id: string }>`
      DELETE FROM notification_devices
      WHERE id = ${id} AND user_id = ${userId}
      RETURNING id
    `.execute(this.db);
    return result.rows.length === 1;
  }

  async findPreferences(userId: string): Promise<PreferencesRecord | null> {
    const result = await sql<PreferencesRecord>`
      SELECT user_id AS "userId",
             push_enabled AS "pushEnabled",
             email_enabled AS "emailEnabled",
             updated_at AS "updatedAt",
             ${VERSION_EXPRESSION}::float8 AS version
      FROM notification_preferences
      WHERE user_id = ${userId}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  /** Creates the default row (both channels on) if the user has none yet. */
  async ensurePreferences(userId: string): Promise<PreferencesRecord> {
    await sql`
      INSERT INTO notification_preferences (user_id)
      VALUES (${userId})
      ON CONFLICT (user_id) DO NOTHING
    `.execute(this.db);
    const preferences = await this.findPreferences(userId);
    if (!preferences) throw new Error('notification preferences were not created');
    return preferences;
  }

  /**
   * Compare-and-set on the derived version. Returns null when the caller's
   * version is stale, so two administrators (or two devices) cannot silently
   * overwrite each other.
   */
  async updatePreferences(
    userId: string,
    expectedVersion: number,
    patch: { readonly pushEnabled?: boolean; readonly emailEnabled?: boolean },
  ): Promise<PreferencesRecord | null> {
    const push = patch.pushEnabled ?? null;
    const email = patch.emailEnabled ?? null;
    const result = await sql<PreferencesRecord>`
      UPDATE notification_preferences
      SET push_enabled = COALESCE(${push}::boolean, push_enabled),
          email_enabled = COALESCE(${email}::boolean, email_enabled)
      WHERE user_id = ${userId}
        AND ${VERSION_EXPRESSION} = ${expectedVersion}
      RETURNING user_id AS "userId",
                push_enabled AS "pushEnabled",
                email_enabled AS "emailEnabled",
                updated_at AS "updatedAt",
                ${VERSION_EXPRESSION}::float8 AS version
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async preferencesVersion(userId: string): Promise<number | null> {
    const result = await sql<{ version: number }>`
      SELECT ${VERSION_EXPRESSION}::float8 AS version
      FROM notification_preferences
      WHERE user_id = ${userId}
    `.execute(this.db);
    return result.rows[0]?.version ?? null;
  }

  async insertNotification(
    trx: Transaction<DB>,
    input: NotificationInsert,
  ): Promise<{ id: string; createdAt: Date }> {
    const result = await sql<{ id: string; createdAt: Date }>`
      INSERT INTO notifications (user_id, kind, data)
      VALUES (${input.userId}, ${input.kind}, ${JSON.stringify(input.data)}::jsonb)
      RETURNING id, created_at AS "createdAt"
    `.execute(trx);
    const row = result.rows[0];
    if (!row) throw new Error('notification insert returned no row');
    return row;
  }

  async insertDelivery(trx: Transaction<DB>, input: DeliveryInsert): Promise<string> {
    const result = await sql<{ id: string }>`
      INSERT INTO notification_deliveries (notification_id, device_id, channel)
      VALUES (${input.notificationId}, ${input.deviceId}, ${input.channel})
      RETURNING id
    `.execute(trx);
    const row = result.rows[0];
    if (!row) throw new Error('delivery insert returned no row');
    return row.id;
  }

  /**
   * Rows the sender may act on. `sent` and `skipped` are terminal: a redelivery
   * of the same event never sends a second push or email. A queued row that
   * already failed transiently is retried until the attempt cap.
   */
  async listDeliveryWork(notificationId: string): Promise<readonly DeliveryWorkItem[]> {
    const result = await sql<DeliveryWorkItem>`
      SELECT d.id,
             d.notification_id AS "notificationId",
             d.device_id AS "deviceId",
             d.channel,
             d.status,
             d.attempts,
             d.provider_message_id AS "providerMessageId",
             n.user_id AS "userId",
             n.kind,
             n.data,
             v.token_ciphertext AS "tokenCiphertext",
             v.platform AS "devicePlatform"
      FROM notification_deliveries d
      JOIN notifications n ON n.id = d.notification_id
      LEFT JOIN notification_devices v ON v.id = d.device_id
      WHERE d.notification_id = ${notificationId}
      ORDER BY d.created_at ASC, d.id ASC
    `.execute(this.db);
    return result.rows;
  }

  async markSent(id: string, providerMessageId: string): Promise<void> {
    await sql`
      UPDATE notification_deliveries
      SET status = 'sent',
          provider_message_id = ${providerMessageId},
          attempts = attempts + 1,
          last_error = NULL
      WHERE id = ${id} AND status = 'queued'
    `.execute(this.db);
  }

  async markSkipped(id: string, reason: string): Promise<void> {
    await sql`
      UPDATE notification_deliveries
      SET status = 'skipped', last_error = ${reason}
      WHERE id = ${id} AND status = 'queued'
    `.execute(this.db);
  }

  /**
   * Records a failure. A retryable failure keeps the row queued (attempts are
   * counted so the sender can stop at the cap); a permanent one is terminal.
   */
  async markFailed(
    id: string,
    error: { readonly code: string; readonly message: string; readonly retryable: boolean },
  ): Promise<void> {
    const status = error.retryable ? 'queued' : 'failed';
    // Only the provider code and a fixed description are stored: no tokens,
    // no recipient addresses, no provider response bodies.
    const recorded = `${error.code}: ${error.message}`.slice(0, 300);
    await sql`
      UPDATE notification_deliveries
      SET status = ${status},
          attempts = attempts + 1,
          last_error = ${recorded}
      WHERE id = ${id} AND status = 'queued'
    `.execute(this.db);
  }

  async findUserContact(userId: string): Promise<{ email: string | null; status: string } | null> {
    const result = await sql<{ email: string | null; status: string }>`
      SELECT email, status
      FROM users
      WHERE id = ${userId}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async notificationsForUser(
    userId: string,
    limit: number,
  ): Promise<readonly { id: string; kind: string; data: unknown; createdAt: Date }[]> {
    const result = await sql<{ id: string; kind: string; data: unknown; createdAt: Date }>`
      SELECT id, kind, data, created_at AS "createdAt"
      FROM notifications
      WHERE user_id = ${userId}
      ORDER BY created_at DESC, id DESC
      LIMIT ${limit}
    `.execute(this.db);
    return result.rows;
  }
}
