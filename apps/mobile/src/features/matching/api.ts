import type { paths } from '@hs/api-client';

import { createTransport, type Transport, type TransportConfig } from '../workers/transport.js';

export type Opportunity =
  paths['/v1/worker/opportunities']['get']['responses'][200]['content']['application/json']['items'][number];
export type OpportunityPage =
  paths['/v1/worker/opportunities']['get']['responses'][200]['content']['application/json'];
export type OpportunityQuery =
  paths['/v1/worker/opportunities']['get']['parameters']['query'];
export type AcceptOpportunityBody =
  paths['/v1/worker/opportunities/{id}/accept']['post']['requestBody']['content']['application/json'];
export type AcceptedOpportunity =
  paths['/v1/worker/opportunities/{id}/accept']['post']['responses'][200]['content']['application/json'];
export type DeclineOpportunityBody =
  paths['/v1/worker/opportunities/{id}/decline']['post']['requestBody']['content']['application/json'];
export type DeclinedOpportunity =
  paths['/v1/worker/opportunities/{id}/decline']['post']['responses'][200]['content']['application/json'];

export interface OpportunityListParams {
  readonly status?: NonNullable<OpportunityQuery>['status'];
  readonly cursor?: string;
  readonly limit?: number;
}

export interface MatchingApi {
  list(params?: OpportunityListParams): Promise<OpportunityPage>;
  accept(id: string, version: number, idempotencyKey: string): Promise<AcceptedOpportunity>;
  decline(
    id: string,
    version: number,
    idempotencyKey: string,
    reason?: string,
  ): Promise<DeclinedOpportunity>;
}

function listQuery(params: OpportunityListParams | undefined): string {
  if (!params) return '';
  const search = new URLSearchParams();
  if (params.status !== undefined) search.set('status', params.status);
  if (params.cursor !== undefined) search.set('cursor', params.cursor);
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  const encoded = search.toString();
  return encoded.length > 0 ? `?${encoded}` : '';
}

export function createMatchingApi(transport: Transport): MatchingApi {
  return {
    list: (params) =>
      transport<OpportunityPage>({
        method: 'GET',
        path: `/v1/worker/opportunities${listQuery(params)}`,
      }),
    accept: (id, version, idempotencyKey) =>
      transport<AcceptedOpportunity>({
        method: 'POST',
        path: `/v1/worker/opportunities/${encodeURIComponent(id)}/accept`,
        body: { version } satisfies AcceptOpportunityBody,
        idempotencyKey,
      }),
    decline: (id, version, idempotencyKey, reason) =>
      transport<DeclinedOpportunity>({
        method: 'POST',
        path: `/v1/worker/opportunities/${encodeURIComponent(id)}/decline`,
        body: (reason === undefined
          ? { version }
          : { version, reason }) satisfies DeclineOpportunityBody,
        idempotencyKey,
      }),
  };
}

export function matchingApiFromConfig(config: TransportConfig): MatchingApi {
  return createMatchingApi(createTransport(config));
}
