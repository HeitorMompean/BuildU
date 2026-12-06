import type { PushDeviceClient, PushPlatform } from '../../notifications/index.js';

/**
 * Notification settings feature (R09-M).
 *
 * Framework-free so it can be unit tested without a renderer. The screen owns
 * presentation; this module owns the API shape, safe error messages and the
 * deep-link allowlist.
 */

export interface NotificationPreferencesDto {
  readonly pushEnabled: boolean;
  readonly emailEnabled: boolean;
  readonly marketingEnabled: boolean;
  readonly quietHours: unknown;
  readonly updatedAt: string;
  readonly version: number;
}

export interface NotificationPreferencesClient {
  getPreferences(): Promise<NotificationPreferencesDto>;
  updatePreferences(input: {
    readonly version: number;
    readonly pushEnabled?: boolean;
    readonly emailEnabled?: boolean;
  }): Promise<NotificationPreferencesDto>;
}

export interface NotificationSettingsView {
  readonly pushEnabled: boolean;
  readonly emailEnabled: boolean;
  readonly version: number;
  readonly updatedLabel: string;
}

export type NotificationChannel = 'push' | 'email';

export class NotificationApiError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super(code);
    this.name = 'NotificationApiError';
  }
}

/**
 * Minimal fetch client. Errors carry a code and status only: response bodies
 * from providers or the API are never surfaced or logged by the app.
 */
export function createNotificationPreferencesClient(options: {
  readonly baseUrl: string;
  readonly getToken: () => string | null;
  readonly fetchImpl?: typeof fetch;
}): NotificationPreferencesClient {
  const request = async (path: string, init?: RequestInit): Promise<NotificationPreferencesDto> => {
    const fetchImpl = options.fetchImpl ?? fetch;
    const token = options.getToken();
    const response = await fetchImpl(`${options.baseUrl}${path}`, {
      ...init,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      let code = 'NOTIFICATIONS_UNAVAILABLE';
      try {
        const body = (await response.json()) as { code?: unknown };
        if (typeof body.code === 'string' && /^[A-Z0-9_]{3,64}$/.test(body.code)) code = body.code;
      } catch {
        // A non-JSON error body is not useful to the client.
      }
      throw new NotificationApiError(code, response.status);
    }
    return (await response.json()) as NotificationPreferencesDto;
  };

  return {
    getPreferences: () => request('/v1/notification-preferences'),
    updatePreferences: (input) =>
      request('/v1/notification-preferences', {
        method: 'PATCH',
        body: JSON.stringify({
          version: input.version,
          ...(input.pushEnabled === undefined ? {} : { pushEnabled: input.pushEnabled }),
          ...(input.emailEnabled === undefined ? {} : { emailEnabled: input.emailEnabled }),
        }),
      }),
  };
}

export function createNotificationDeviceClient(options: {
  readonly baseUrl: string;
  readonly getToken: () => string | null;
  readonly fetchImpl?: typeof fetch;
}): PushDeviceClient {
  const headers = (): Record<string, string> => {
    const token = options.getToken();
    return {
      accept: 'application/json',
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    };
  };

  return {
    async registerDevice(id, input: { platform: PushPlatform; token: string; appVersion: string }) {
      const fetchImpl = options.fetchImpl ?? fetch;
      const response = await fetchImpl(`${options.baseUrl}/v1/notification-devices/${id}`, {
        method: 'PUT',
        headers: headers(),
        body: JSON.stringify(input),
      });
      if (!response.ok) throw new NotificationApiError(await errorCodeFrom(response), response.status);
      return (await response.json()) as { id: string; version: number };
    },
    async unregisterDevice(id) {
      const fetchImpl = options.fetchImpl ?? fetch;
      const response = await fetchImpl(`${options.baseUrl}/v1/notification-devices/${id}`, {
        method: 'DELETE',
        headers: headers(),
      });
      if (!response.ok && response.status !== 404) {
        throw new NotificationApiError(await errorCodeFrom(response), response.status);
      }
    },
  };
}

async function errorCodeFrom(response: { json: () => Promise<unknown> }): Promise<string> {
  try {
    const body = (await response.json()) as { code?: unknown };
    if (typeof body.code === 'string' && /^[A-Z0-9_]{3,64}$/.test(body.code)) return body.code;
  } catch {
    // Fall through to the generic code.
  }
  return 'NOTIFICATIONS_UNAVAILABLE';
}

export function toSettingsView(dto: NotificationPreferencesDto): NotificationSettingsView {
  return {
    pushEnabled: dto.pushEnabled,
    emailEnabled: dto.emailEnabled,
    version: dto.version,
    updatedLabel: formatUpdated(dto.updatedAt),
  };
}

function formatUpdated(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'recently';
  return date.toISOString().slice(0, 10);
}

/**
 * Optimistic toggle: returns the new view, or throws so the caller can revert
 * the switch. A 409 means another device changed the settings, so the caller
 * reloads rather than retrying blindly.
 */
export async function setChannel(
  client: NotificationPreferencesClient,
  current: NotificationPreferencesDto,
  channel: NotificationChannel,
  enabled: boolean,
): Promise<NotificationPreferencesDto> {
  return client.updatePreferences({
    version: current.version,
    ...(channel === 'push' ? { pushEnabled: enabled } : { emailEnabled: enabled }),
  });
}

const PROTECTED_PATH = /^\/(bookings|quotes|jobs|disputes|payments)\/[0-9a-f-]{36}$/i;

/**
 * Notifications may only open in-app destinations. Protected routes require a
 * session here and, authoritatively, ownership on the server: a deep link is
 * never proof that the recipient may read the target.
 */
export function resolveNotificationLink(
  link: unknown,
  session: { readonly isAuthenticated: boolean },
): { readonly path: string } | null {
  if (typeof link !== 'string' || link.length === 0 || link.length > 200) return null;
  if (!link.startsWith('/') || link.startsWith('//')) return null;
  if (link.includes('..') || link.includes('?') || link.includes('#') || link.includes('\\')) return null;
  if (link === '/settings/notifications') return { path: link };
  if (!PROTECTED_PATH.test(link)) return null;
  return session.isAuthenticated ? { path: link } : null;
}

const SAFE_MESSAGES: Record<string, string> = {
  STALE_VERSION: 'Notification settings changed on another device. Reloading the latest values.',
  DEVICE_TOKEN_CONFLICT: 'Push notifications are already enabled for another account on this device.',
  DEVICE_ID_CONFLICT: 'This device is registered to another account.',
  NOTIFICATION_PREFERENCE_UNSUPPORTED: 'That setting is not available yet.',
  NOTIFICATIONS_UNAVAILABLE: 'Notification settings could not be loaded. Try again.',
};

export function settingsErrorMessage(code: string | null): string {
  if (!code) return 'Something went wrong. Try again.';
  return SAFE_MESSAGES[code] ?? 'Something went wrong. Try again.';
}
