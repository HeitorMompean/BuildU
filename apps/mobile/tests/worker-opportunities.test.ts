import { describe, expect, it } from 'vitest';

import {
  canDecide,
  coarseAreaLabel,
  decisionFor,
  distanceLabel,
  quoteDeadlineLabel,
  remainingLabel,
  scheduleLabel,
  type Opportunity,
} from '../src/features/matching/index.js';

const NOW = Date.parse('2026-05-01T12:00:00.000Z');

function opportunity(overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    status: 'open',
    job: {
      jobId: '22222222-2222-4222-8222-222222222222',
      serviceId: '33333333-3333-4333-8333-333333333333',
      title: 'Replace a fence panel',
      schedule: { startAt: '2026-05-04T09:00:00.000Z', endAt: null, flexibility: 'fixed' },
      approximateArea: { latitude: 51.5074, longitude: -0.1278 },
      distanceMeters: 4200,
      budget: { amountMinor: '25000', currency: 'GBP' },
    },
    rankScore: '0.91',
    expiresAt: '2026-05-01T13:00:00.000Z',
    createdAt: '2026-05-01T11:00:00.000Z',
    version: 1,
    ...overrides,
  };
}

describe('opportunity decisions', () => {
  it('allows accepting an open, unexpired opportunity', () => {
    expect(decisionFor(opportunity(), NOW)).toBe('accept');
    expect(canDecide(opportunity(), NOW)).toBe(true);
  });

  it('blocks an expired opportunity', () => {
    const expired = opportunity({ expiresAt: '2026-05-01T11:59:59.000Z' });
    expect(decisionFor(expired, NOW)).toBe('expired');
    expect(canDecide(expired, NOW)).toBe(false);
  });

  it('blocks a decided opportunity regardless of expiry', () => {
    for (const status of ['accepted', 'declined', 'withdrawn', 'expired'] as const) {
      expect(decisionFor(opportunity({ status }), NOW)).toBe('decided');
    }
  });

  it('treats the exact expiry instant as expired', () => {
    const exact = opportunity({ expiresAt: new Date(NOW).toISOString() });
    expect(decisionFor(exact, NOW)).toBe('expired');
  });
});

describe('location privacy', () => {
  it('shows only a one-decimal coarse area, never the exact point', () => {
    const label = coarseAreaLabel({ latitude: 51.5074, longitude: -0.1278 });
    expect(label).toBe('Approx. 51.5, -0.1');
    expect(label).not.toContain('51.5074');
  });

  it('never renders an address or full precision coordinate', () => {
    const label = coarseAreaLabel({ latitude: 40.712776, longitude: -74.005974 });
    expect(label).toBe('Approx. 40.7, -74.0');
  });

  it('formats distance with bounded precision', () => {
    expect(distanceLabel(840)).toBe('840 m away');
    expect(distanceLabel(4200)).toBe('4.2 km away');
    expect(distanceLabel(Number.NaN)).toBe('Distance unavailable');
  });
});

describe('time labels', () => {
  it('counts down to expiry', () => {
    expect(remainingLabel(new Date(NOW + 45 * 60_000).toISOString(), NOW)).toBe('45 min left');
    expect(remainingLabel(new Date(NOW + 2 * 3_600_000).toISOString(), NOW)).toBe('2 h left');
    expect(
      remainingLabel(new Date(NOW + (2 * 60 + 15) * 60_000).toISOString(), NOW),
    ).toBe('2 h 15 min left');
    expect(remainingLabel(new Date(NOW).toISOString(), NOW)).toBe('Expired');
  });

  it('describes a schedule and falls back when end is missing', () => {
    expect(scheduleLabel('2026-05-04T09:00:00.000Z', null)).toContain('at');
    expect(scheduleLabel('not-a-date', null)).toBe('Schedule to be agreed');
  });

  it('reports the quote deadline from the accept response', () => {
    expect(quoteDeadlineLabel('2026-05-01T18:30:00.000Z')).toContain('Submit your quote by');
    expect(quoteDeadlineLabel('nope')).toBe('Submit your quote soon');
  });
});
