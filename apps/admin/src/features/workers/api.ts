// R05-C: typed admin worker API, derived from the generated contract types.
import type { paths } from '@hs/api-client';

import type { AdminApiOptions } from '../users/api';
import { AdminApiError, isUuidV4, requestJson } from '../users/shared/transport';
import {
  sanitiseWorkerListFilters,
  type WorkerListFilters,
} from './filters';

export type AdminWorker =
  paths['/v1/admin/workers/{id}']['get']['responses'][200]['content']['application/json'];
export type AdminWorkerPage =
  paths['/v1/admin/workers']['get']['responses'][200]['content']['application/json'];
export type WorkerVerificationRequest = NonNullable<
  paths['/v1/admin/workers/{id}/verification']['post']['requestBody']
>['content']['application/json'];

function options(api: AdminApiOptions): {
  baseUrl: string | undefined;
  token: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
} {
  return {
    baseUrl: api.baseUrl,
    token: api.token,
    ...(api.fetchImpl ? { fetchImpl: api.fetchImpl } : {}),
    ...(api.timeoutMs === undefined ? {} : { timeoutMs: api.timeoutMs }),
  };
}

function workerId(id: string): string {
  if (!isUuidV4(id)) throw new AdminApiError('INVALID_ID', 400);
  return id;
}

export async function listAdminWorkers(
  query: WorkerListFilters,
  api: AdminApiOptions,
): Promise<AdminWorkerPage> {
  const filters = sanitiseWorkerListFilters(query);
  return requestJson<AdminWorkerPage>({
    ...options(api),
    path: '/v1/admin/workers',
    params: {
      verificationStatus: filters.verificationStatus,
      query: filters.query,
      cursor: filters.cursor,
    },
  });
}

export async function getAdminWorker(id: string, api: AdminApiOptions): Promise<AdminWorker> {
  return requestJson<AdminWorker>({
    ...options(api),
    path: `/v1/admin/workers/${workerId(id)}`,
  });
}

/**
 * Records a verification decision. The version guard makes a duplicate
 * submission a 409 rather than a second transition.
 */
export async function decideWorkerVerification(
  id: string,
  input: WorkerVerificationRequest,
  api: AdminApiOptions,
): Promise<AdminWorker> {
  return requestJson<AdminWorker>({
    ...options(api),
    path: `/v1/admin/workers/${workerId(id)}/verification`,
    method: 'POST',
    body: input,
  });
}
