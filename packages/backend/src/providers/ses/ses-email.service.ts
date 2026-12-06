import { Inject, Injectable, Optional } from '@nestjs/common';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';

import {
  classifyProviderError,
  failed,
  sent,
  type ProviderSendResult,
} from '../../modules/notifications/provider-result.js';

/**
 * SES email adapter.
 *
 * The message body is generated from a static template; no notification data
 * is interpolated into it, so email content cannot leak booking addresses,
 * amounts or tokens. Delivery errors are mapped to a small code set and never
 * include the recipient address.
 */
export const SES_EMAIL_CLIENT = Symbol.for('hs.providers.ses.client');

export interface SesEmailClient {
  send(input: {
    readonly from: string;
    readonly to: string;
    readonly subject: string;
    readonly text: string;
  }): Promise<{ readonly messageId: string }>;
}

export interface SesEmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly notificationId: string;
}

/** Production client: SESv2 `SendEmail` with a plain-text body. */
export function createSesEmailClient(region: string, configurationSetName?: string): SesEmailClient {
  const client = new SESv2Client({ region });
  return {
    async send(input) {
      const response = await client.send(
        new SendEmailCommand({
          FromEmailAddress: input.from,
          Destination: { ToAddresses: [input.to] },
          ...(configurationSetName ? { ConfigurationSetName: configurationSetName } : {}),
          Content: {
            Simple: {
              Subject: { Data: input.subject, Charset: 'UTF-8' },
              Body: { Text: { Data: input.text, Charset: 'UTF-8' } },
            },
          },
        }),
      );
      if (!response.MessageId) throw new Error('SES returned no message id');
      return { messageId: response.MessageId };
    },
  };
}

@Injectable()
export class SesEmailService {
  constructor(@Optional() @Inject(SES_EMAIL_CLIENT) private readonly client: SesEmailClient | null = null) {}

  async send(message: SesEmailMessage): Promise<ProviderSendResult> {
    if (!this.client) {
      return failed('SesUnconfigured', 'the email provider is not configured', true);
    }
    try {
      const result = await this.client.send({
        from: process.env.SES_FROM_ADDRESS ?? 'no-reply@localhost',
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
      return sent(result.messageId);
    } catch (error) {
      const name = providerErrorName(error);
      return classifyProviderError(name, 'the email provider rejected the message');
    }
  }
}

/** Reads an AWS SDK error `name` without ever stringifying the error body. */
export function providerErrorName(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const name = (error as { readonly name?: unknown }).name;
    if (typeof name === 'string' && name.length > 0) return name;
    const code = (error as { readonly Code?: unknown }).Code;
    if (typeof code === 'string' && code.length > 0) return code;
  }
  return 'SesError';
}
