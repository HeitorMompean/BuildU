import type { paths } from '@hs/api-client';

import { createTransport, type Transport, type TransportConfig } from './transport.js';

export type WorkerProfile =
  paths['/v1/worker/profile']['get']['responses'][200]['content']['application/json'];
export type WorkerProfileInput =
  paths['/v1/worker/profile']['put']['requestBody']['content']['application/json'];
export type ServiceAreaInput =
  paths['/v1/worker/service-area']['put']['requestBody']['content']['application/json'];
export type Availability =
  paths['/v1/worker/availability']['get']['responses'][200]['content']['application/json'];
export type AvailabilityInput =
  paths['/v1/worker/availability']['put']['requestBody']['content']['application/json'];

export interface WorkerApi {
  getProfile(): Promise<WorkerProfile>;
  replaceProfile(input: WorkerProfileInput, idempotencyKey: string): Promise<WorkerProfile>;
  replaceServiceArea(input: ServiceAreaInput, idempotencyKey: string): Promise<WorkerProfile>;
  getAvailability(): Promise<Availability>;
  replaceAvailability(input: AvailabilityInput, idempotencyKey: string): Promise<Availability>;
}

export function createWorkerApi(transport: Transport): WorkerApi {
  return {
    getProfile: () => transport<WorkerProfile>({ method: 'GET', path: '/v1/worker/profile' }),
    replaceProfile: (input, idempotencyKey) =>
      transport<WorkerProfile>({
        method: 'PUT',
        path: '/v1/worker/profile',
        body: input,
        idempotencyKey,
      }),
    replaceServiceArea: (input, idempotencyKey) =>
      transport<WorkerProfile>({
        method: 'PUT',
        path: '/v1/worker/service-area',
        body: input,
        idempotencyKey,
      }),
    getAvailability: () =>
      transport<Availability>({ method: 'GET', path: '/v1/worker/availability' }),
    replaceAvailability: (input, idempotencyKey) =>
      transport<Availability>({
        method: 'PUT',
        path: '/v1/worker/availability',
        body: input,
        idempotencyKey,
      }),
  };
}

export function workerApiFromConfig(config: TransportConfig): WorkerApi {
  return createWorkerApi(createTransport(config));
}
