import type { JobDto, JobLocationDto } from './types.js';

/** Synthetic job for tests and fixtures; never written to the API. */
export function makeJob(overrides: Partial<JobDto> = {}): JobDto {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    customerId: '22222222-2222-4222-8222-222222222222',
    serviceId: '33333333-3333-4333-8333-333333333333',
    status: 'open',
    title: 'Fix a leaking kitchen tap',
    schedule: { startAt: '2030-01-02T09:00:00.000Z', endAt: null, flexibility: 'fixed' },
    location: makeLocation(),
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    version: 1,
    description: 'The cold tap under the kitchen sink drips constantly.',
    requirements: {},
    budget: null,
    quoteCount: 0,
    acceptedQuoteId: null,
    ...overrides,
  };
}

export function makeLocation(overrides: Partial<JobLocationDto> = {}): JobLocationDto {
  return {
    latitude: null,
    longitude: null,
    addressLine1: null,
    addressLine2: null,
    city: 'London',
    postcode: null,
    exact: false,
    radiusMeters: 1000,
    ...overrides,
  };
}
