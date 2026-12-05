// R05-C: typed admin job API, derived from the generated contract types.
import type { paths } from '@hs/api-client';

import type { AdminApiOptions } from '../users/api';
import { AdminApiError, isUuidV4, requestJson } from '../users/shared/transport';
import { jobListQueryParams, sanitiseJobListFilters, type JobListFilters } from './filters';

export type AdminJob =
  paths['/v1/admin/jobs/{id}']['get']['responses'][200]['content']['application/json'];
export type AdminJobPage =
  paths['/v1/admin/jobs']['get']['responses'][200]['content']['application/json'];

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

function jobId(id: string): string {
  if (!isUuidV4(id)) throw new AdminApiError('INVALID_ID', 400);
  return id;
}

export async function listAdminJobs(
  query: JobListFilters,
  api: AdminApiOptions,
): Promise<AdminJobPage> {
  return requestJson<AdminJobPage>({
    ...options(api),
    path: '/v1/admin/jobs',
    params: jobListQueryParams(sanitiseJobListFilters(query)),
  });
}

export async function getAdminJob(id: string, api: AdminApiOptions): Promise<AdminJob> {
  return requestJson<AdminJob>({
    ...options(api),
    path: `/v1/admin/jobs/${jobId(id)}`,
  });
}
