import { describe, expect, it } from 'vitest';

import { renderNotification, safeDeepLink } from './notification-content.js';

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';

describe('notification content', () => {
  it('renders static copy and an in-app booking link', () => {
    const content = renderNotification('booking.completed', { bookingId: BOOKING_ID });
    expect(content.title).toBe('Booking completed');
    expect(content.deepLink).toBe(`/bookings/${BOOKING_ID}`);
  });

  it('never interpolates data into visible copy', () => {
    const content = renderNotification('booking.scheduled', {
      bookingId: BOOKING_ID,
      address: '1 Secret Street',
      amountMinor: '195000',
    });
    expect(content.body).not.toContain('Secret');
    expect(content.body).not.toContain('195000');
  });

  it('drops a non-uuid identifier instead of building a link', () => {
    const content = renderNotification('quote.received', { quoteId: '../../admin' });
    expect(content.deepLink).toBeNull();
  });

  it('rejects an unknown kind', () => {
    expect(() => renderNotification('payment.settled', {})).toThrow(/no template exists/);
  });

  it('allows the settings destination only', () => {
    expect(safeDeepLink('/settings/notifications')).toBe('/settings/notifications');
    expect(safeDeepLink('/settings/account')).toBeNull();
  });

  it('rejects absolute, protocol-relative, traversal and query links', () => {
    for (const link of [
      'https://evil.example/bookings/1',
      '//evil.example/bookings/1',
      'javascript:alert(1)',
      '/bookings/../../admin',
      `/bookings/${BOOKING_ID}?next=evil`,
      `/bookings/${BOOKING_ID}#fragment`,
    ]) {
      expect(safeDeepLink(link)).toBeNull();
    }
  });

  it('accepts an array-shaped data payload without reading it', () => {
    expect(renderNotification('review.received', ['secret']).deepLink).toBeNull();
  });
});
