import { describe, expect, it } from 'vitest';
import { initSentry, scrubEvent, scrubText, scrubValue } from '../src/sentry.js';

describe('Sentry scrubbing', () => {
  it('redacts emails, tokens, and phone numbers from free text', () => {
    const text = 'contact jane.doe@example.com or +1 (555) 867-5309';
    expect(scrubText(text)).toContain('[redacted-email]');
    expect(scrubText(text)).toContain('[redacted-phone]');
    expect(scrubText(text)).not.toContain('jane.doe@example.com');
    // Assembled at runtime so the fixture never looks like a committed token.
    const jwt = ['eyJhbGciOiJSUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'c2lnbmF0dXJlLXNpZ25hdHVyZQ'].join('.');
    expect(scrubText(jwt)).toBe('[redacted-token]');
  });

  it('redacts sensitive keys at any nesting depth', () => {
    const scrubbed = scrubValue({
      message: 'booking failed',
      request: {
        headers: { authorization: 'Bearer abc', cookie: 'session=1' },
        body: { email: 'a@b.co', note: 'call 555-123-4567' },
      },
      context: { lat: 51.5, lng: -0.12, address: '1 Example Street' },
    }) as Record<string, unknown>;

    expect(scrubbed.message).toBe('booking failed');
    expect(JSON.stringify(scrubbed)).not.toContain('Bearer abc');
    expect(JSON.stringify(scrubbed)).not.toContain('a@b.co');
    expect(JSON.stringify(scrubbed)).not.toContain('51.5');
  });

  it('scrubs an event payload without changing its shape', () => {
    const event = { exception: { values: [{ value: 'user x@y.com failed' }] } };
    expect(scrubEvent(event)).toEqual({
      exception: { values: [{ value: 'user [redacted-email] failed' }] },
    });
  });

  it('is disabled without a DSN and never throws when the package is absent', () => {
    expect(initSentry(undefined)).toEqual({ enabled: false, reason: 'no-dsn' });
    expect(initSentry('https://key@sentry.example.com/1')).toEqual({
      enabled: false,
      reason: 'package-unavailable',
    });
  });
});
