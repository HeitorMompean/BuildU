import { DEFAULT_HTTP_DEPS, requestJson, type HttpDeps } from '../catalog/http.js';
import type {
  CancelJobDto,
  CreateJobDto,
  JobDto,
  JobPageDto,
  JobsQuery,
  UpdateJobDto,
} from './types.js';

export interface JobsApi {
  listJobs(query: JobsQuery): Promise<JobPageDto>;
  getJob(id: string): Promise<JobDto>;
  createJob(payload: CreateJobDto, idempotencyKey: string): Promise<JobDto>;
  updateJob(id: string, payload: UpdateJobDto): Promise<JobDto>;
  cancelJob(id: string, payload: CancelJobDto, idempotencyKey: string): Promise<JobDto>;
}

export function createJobsApi(deps: HttpDeps): JobsApi {
  return {
    listJobs: (query) =>
      requestJson<JobPageDto>(deps, '/v1/jobs', {
        method: 'GET',
        query: {
          cursor: query.cursor,
          limit: query.limit,
          status: query.status,
          serviceId: query.serviceId,
          scheduledAfter: query.scheduledAfter,
        },
      }),
    getJob: (id) => requestJson<JobDto>(deps, `/v1/jobs/${encodeURIComponent(id)}`, { method: 'GET' }),
    createJob: (payload, idempotencyKey) =>
      requestJson<JobDto>(deps, '/v1/jobs', {
        method: 'POST',
        body: payload,
        idempotencyKey,
      }),
    updateJob: (id, payload) =>
      requestJson<JobDto>(deps, `/v1/jobs/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: payload,
      }),
    cancelJob: (id, payload, idempotencyKey) =>
      requestJson<JobDto>(deps, `/v1/jobs/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        body: payload,
        idempotencyKey,
      }),
  };
}

export const jobsApi: JobsApi = createJobsApi(DEFAULT_HTTP_DEPS);
