import type { paths } from '@hs/api-client';

import { createTransport, type Transport, type TransportConfig } from '../workers/transport.js';

export type Booking =
  paths['/v1/bookings/{id}']['get']['responses'][200]['content']['application/json'];
export type BookingPage =
  paths['/v1/bookings']['get']['responses'][200]['content']['application/json'];
export type BookingQuery = paths['/v1/bookings']['get']['parameters']['query'];
export type BookingTransitionBody =
  paths['/v1/bookings/{id}/start']['post']['requestBody']['content']['application/json'];
export type CancelBookingBody =
  paths['/v1/bookings/{id}/cancel']['post']['requestBody']['content']['application/json'];

export interface BookingListParams {
  readonly status?: NonNullable<BookingQuery>['status'];
  readonly cursor?: string;
  readonly limit?: number;
}

export interface BookingsApi {
  list(params?: BookingListParams): Promise<BookingPage>;
  get(id: string): Promise<Booking>;
  start(id: string, version: number, idempotencyKey: string): Promise<Booking>;
  complete(id: string, version: number, idempotencyKey: string): Promise<Booking>;
  cancel(id: string, version: number, reason: string, idempotencyKey: string): Promise<Booking>;
}

function listQuery(params: BookingListParams | undefined): string {
  if (!params) return '';
  const search = new URLSearchParams();
  if (params.status !== undefined) search.set('status', params.status);
  if (params.cursor !== undefined) search.set('cursor', params.cursor);
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  const encoded = search.toString();
  return encoded.length > 0 ? `?${encoded}` : '';
}

function transitionPath(id: string, action: 'start' | 'complete' | 'cancel'): string {
  return `/v1/bookings/${encodeURIComponent(id)}/${action}`;
}

export function createBookingsApi(transport: Transport): BookingsApi {
  return {
    list: (params) =>
      transport<BookingPage>({ method: 'GET', path: `/v1/bookings${listQuery(params)}` }),
    get: (id) => transport<Booking>({ method: 'GET', path: `/v1/bookings/${encodeURIComponent(id)}` }),
    start: (id, version, idempotencyKey) =>
      transport<Booking>({
        method: 'POST',
        path: transitionPath(id, 'start'),
        body: { version } satisfies BookingTransitionBody,
        idempotencyKey,
      }),
    complete: (id, version, idempotencyKey) =>
      transport<Booking>({
        method: 'POST',
        path: transitionPath(id, 'complete'),
        body: { version } satisfies BookingTransitionBody,
        idempotencyKey,
      }),
    cancel: (id, version, reason, idempotencyKey) =>
      transport<Booking>({
        method: 'POST',
        path: transitionPath(id, 'cancel'),
        body: { version, reason } satisfies CancelBookingBody,
        idempotencyKey,
      }),
  };
}

export function bookingsApiFromConfig(config: TransportConfig): BookingsApi {
  return createBookingsApi(createTransport(config));
}
