import { Injectable } from '@nestjs/common';

import { SesEmailService } from '../../providers/ses/ses-email.service.js';
import { renderNotification } from './notification-content.js';
import type { ProviderSendResult } from './provider-result.js';

/**
 * Email channel orchestration. The body is the static template text, never a
 * rendered booking address or payment amount, and the recipient address is
 * passed straight to SES without being recorded in the delivery row.
 */
@Injectable()
export class EmailService {
  constructor(private readonly ses: SesEmailService) {}

  async send(input: {
    readonly to: string;
    readonly kind: string;
    readonly data: unknown;
    readonly notificationId: string;
  }): Promise<ProviderSendResult> {
    const content = renderNotification(input.kind, input.data);
    return this.ses.send({
      to: input.to,
      subject: content.title,
      text: content.body,
      notificationId: input.notificationId,
    });
  }
}
