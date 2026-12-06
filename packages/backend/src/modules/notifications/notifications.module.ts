import { Module } from '@nestjs/common';

import { ExpoPushService } from '../../providers/expo/expo-push.service.js';
import { createSesEmailClient, SES_EMAIL_CLIENT, SesEmailService } from '../../providers/ses/ses-email.service.js';
import { NotificationDeliveryHandler } from './delivery-handler.js';
import { EmailService } from './email.service.js';
import { TOKEN_CIPHER } from './device-token.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsRepository } from './notifications.repository.js';
import { NotificationsService, defaultTokenCipher } from './notifications.service.js';
import { PushService } from './push.service.js';

@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationsRepository,
    PushService,
    EmailService,
    ExpoPushService,
    SesEmailService,
    NotificationDeliveryHandler,
    {
      // Fails closed when the key is absent: registration and push return 503
      // instead of storing a plaintext token.
      provide: TOKEN_CIPHER,
      useFactory: () => defaultTokenCipher(),
    },
    {
      // The SDK client is built once per process. Without a sender address the
      // adapter reports an unconfigured provider rather than throwing at boot.
      provide: SES_EMAIL_CLIENT,
      useFactory: () => {
        const from = process.env['SES_FROM_ADDRESS'];
        if (!from) return null;
        return createSesEmailClient(
          process.env['AWS_REGION'] ?? 'us-east-1',
          process.env['SES_CONFIGURATION_SET'],
        );
      },
    },
  ],
  exports: [NotificationsService, NotificationDeliveryHandler],
})
export class NotificationsModule {}
