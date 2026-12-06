import { Inject, Injectable, Optional } from '@nestjs/common';

import {
  classifyProviderError,
  failed,
  sent,
  type ProviderSendResult,
} from '../../modules/notifications/provider-result.js';

/**
 * Expo Push API adapter.
 *
 * The adapter owns only the wire call and the error taxonomy. Tokens are never
 * logged, echoed in errors, or included in returned messages; a failed send
 * reports the Expo error code and a fixed description.
 */
export const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
export const EXPO_HTTP = Symbol.for('hs.providers.expo.http');

export interface ExpoHttpResponse {
  readonly status: number;
  json(): Promise<unknown>;
}

export type ExpoHttp = (
  url: string,
  init: { readonly method: 'POST'; readonly headers: Record<string, string>; readonly body: string },
) => Promise<ExpoHttpResponse>;

export interface ExpoPushMessage {
  readonly token: string;
  readonly title: string;
  readonly body: string;
  /** In-app path only; already allowlisted by the caller. */
  readonly deepLink: string | null;
  readonly notificationId: string;
  readonly deviceId: string;
}

interface ExpoTicket {
  readonly status?: unknown;
  readonly id?: unknown;
  readonly message?: unknown;
  readonly details?: { readonly error?: unknown };
}

const defaultHttp: ExpoHttp = async (url, init) => {
  const response = await fetch(url, init);
  return { status: response.status, json: () => response.json() as Promise<unknown> };
};

@Injectable()
export class ExpoPushService {
  constructor(@Optional() @Inject(EXPO_HTTP) private readonly http: ExpoHttp = defaultHttp) {}

  async send(message: ExpoPushMessage): Promise<ProviderSendResult> {
    if (!/^Expo(nent)?PushToken\[[^\]]+\]$/.test(message.token)) {
      // A malformed token is a permanent failure for this device only.
      return failed('InvalidToken', 'push token is not an Expo push token', false);
    }

    let response: ExpoHttpResponse;
    try {
      response = await this.http(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          to: message.token,
          title: message.title,
          body: message.body,
          sound: 'default',
          // Data is identifiers only; no email, address or payment content.
          data: {
            notificationId: message.notificationId,
            deviceId: message.deviceId,
            ...(message.deepLink ? { deepLink: message.deepLink } : {}),
          },
        }),
      });
    } catch {
      return failed('ExpoUnreachable', 'the push provider could not be reached', true);
    }

    if (response.status === 429) {
      return failed('ExpoRateLimited', 'the push provider rejected the request rate', true);
    }
    if (response.status >= 500) {
      return failed('ExpoUnavailable', 'the push provider is unavailable', true);
    }
    if (response.status >= 400) {
      return failed('ExpoRejected', 'the push provider rejected the message', false);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return failed('ExpoInvalidResponse', 'the push provider returned an unreadable response', true);
    }

    const ticket = firstTicket(body);
    if (!ticket) {
      return failed('ExpoInvalidResponse', 'the push provider returned no ticket', true);
    }
    if (ticket.status === 'ok' && typeof ticket.id === 'string' && ticket.id.length > 0) {
      return sent(ticket.id);
    }

    const code = typeof ticket.details?.error === 'string'
      ? ticket.details.error
      : 'ExpoError';
    return classifyProviderError(code, 'the push provider rejected the notification');
  }
}

function firstTicket(body: unknown): ExpoTicket | null {
  if (typeof body !== 'object' || body === null) return null;
  const data = (body as { readonly data?: unknown }).data;
  const ticket = Array.isArray(data) ? data[0] : data;
  return typeof ticket === 'object' && ticket !== null ? (ticket as ExpoTicket) : null;
}
