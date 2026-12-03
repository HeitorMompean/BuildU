import { env } from './config/env.js';

/**
 * `@sentry/react-native` is not installed and dependencies are out of scope for
 * this round. Scrubbing lives here so it is unit-tested and ready, while the
 * adapter stays a no-op until the package is deliberately added.
 */
const REDACTED = '[redacted]';
const SENSITIVE_KEY = /(token|authorization|cookie|password|secret|email|phone|address|location|lat|lng|body)/i;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /\+?\d[\d\s().-]{7,}\d/g;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;

export function scrubText(value: string): string {
  return value
    .replace(EMAIL, '[redacted-email]')
    .replace(JWT, '[redacted-token]')
    .replace(PHONE, '[redacted-phone]');
}

export function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return REDACTED;
  if (typeof value === 'string') return scrubText(value);
  if (Array.isArray(value)) return value.map((entry) => scrubValue(entry, depth + 1));
  if (typeof value === 'object' && value !== null) {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      output[key] = SENSITIVE_KEY.test(key) ? REDACTED : scrubValue(entry, depth + 1);
    }
    return output;
  }
  return value;
}

export function scrubEvent<T>(event: T): T {
  return scrubValue(event) as T;
}

export interface SentryState {
  readonly enabled: boolean;
  readonly reason?: 'no-dsn' | 'package-unavailable';
}

export function initSentry(dsn: string | undefined = env.sentryDsn): SentryState {
  if (!dsn) return { enabled: false, reason: 'no-dsn' };
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sentry = require('@sentry/react-native') as {
      init: (options: Record<string, unknown>) => void;
    };
    sentry.init({
      dsn,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      beforeSend: (event: unknown) => scrubEvent(event),
    });
    return { enabled: true };
  } catch {
    return { enabled: false, reason: 'package-unavailable' };
  }
}
