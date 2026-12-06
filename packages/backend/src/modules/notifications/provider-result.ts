/**
 * Normalised provider outcome. `retryable` drives the delivery record: a
 * transient failure keeps the delivery queued for SQS redelivery, a permanent
 * one marks it failed and stops retrying. Provider messages are stored only
 * after being reduced to a code and a short, token-free description.
 */
export interface ProviderFailure {
  readonly code: string;
  readonly retryable: boolean;
  readonly message: string;
}

export type ProviderSendResult =
  | { readonly ok: true; readonly providerMessageId: string }
  | { readonly ok: false; readonly failure: ProviderFailure };

export function sent(providerMessageId: string): ProviderSendResult {
  return { ok: true, providerMessageId };
}

export function failed(code: string, message: string, retryable: boolean): ProviderSendResult {
  return { ok: false, failure: { code, message, retryable } };
}

/** Provider error codes that can never succeed on retry. */
const PERMANENT_ERROR_CODES = new Set([
  'DeviceNotRegistered',
  'DeviceMessageRateExceeded',
  'InvalidCredentials',
  'MessageTooBig',
  'MessageRejected',
  'MailFromDomainNotVerified',
  'ConfigurationSetDoesNotExist',
  'AccountSuspended',
  'ValidationError',
]);

export function classifyProviderError(code: string, message: string): ProviderSendResult {
  return failed(code, message, !PERMANENT_ERROR_CODES.has(code));
}
