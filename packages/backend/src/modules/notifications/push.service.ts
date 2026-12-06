import { Injectable } from '@nestjs/common';

import { ExpoPushService } from '../../providers/expo/expo-push.service.js';
import { renderNotification } from './notification-content.js';
import type { ProviderSendResult } from './provider-result.js';

/**
 * Push channel orchestration: template selection, content rendering, and the
 * Expo adapter call. The caller decides *whether* to send (preferences,
 * attempts, device state); this service only turns one delivery into one wire
 * request. No database transaction is open while it runs.
 */
@Injectable()
export class PushService {
  constructor(private readonly expo: ExpoPushService) {}

  async send(input: {
    readonly token: string;
    readonly kind: string;
    readonly data: unknown;
    readonly notificationId: string;
    readonly deviceId: string;
  }): Promise<ProviderSendResult> {
    const content = renderNotification(input.kind, input.data);
    return this.expo.send({
      token: input.token,
      title: content.title,
      body: content.body,
      deepLink: content.deepLink,
      notificationId: input.notificationId,
      deviceId: input.deviceId,
    });
  }
}
