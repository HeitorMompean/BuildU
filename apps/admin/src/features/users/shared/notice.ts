// R05-C: fixed human messages for the stable codes the resource actions and
// loaders can produce. Upstream bodies are never interpolated into these.

const NOTICES: Readonly<Record<string, string>> = {
  STATUS_UPDATED: 'The account status was updated.',
  VERIFICATION_RECORDED: 'The verification decision was recorded.',
  CONFIRMATION_REQUIRED: 'Tick the confirmation box before submitting.',
  INVALID_REASON: 'Enter a reason of 3 to 500 characters.',
  INVALID_VERSION: 'This page is out of date. Reload it and try again.',
  INVALID_STATUS: 'Choose a valid account status.',
  INVALID_DECISION: 'Choose a valid verification decision.',
  INVALID_ID: 'That resource id is not valid.',
  FORBIDDEN: 'Your admin account is not permitted to do that.',
  UNAUTHENTICATED: 'Your admin session expired. Sign in again.',
  VERSION_CONFLICT: 'Someone else changed this record. Reload it and try again.',
  NOT_FOUND: 'That record no longer exists.',
  INVALID_REQUEST: 'The request was rejected as invalid.',
  RATE_LIMITED: 'Too many requests. Wait a moment and try again.',
  API_NOT_CONFIGURED: 'The admin service has no API configured.',
  UPSTREAM_TIMEOUT: 'The API did not answer in time. Nothing was changed.',
  UPSTREAM_UNAVAILABLE: 'The API is unavailable. Nothing was changed.',
  UPSTREAM_INVALID: 'The API returned an unreadable response.',
  UNEXPECTED_ERROR: 'Something went wrong.',
};

export function noticeText(code: string | string[] | undefined): string | null {
  const value = Array.isArray(code) ? code[0] : code;
  return value ? (NOTICES[value] ?? null) : null;
}
