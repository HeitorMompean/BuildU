import type { paths } from '@hs/api-client';

import { createTransport, type Transport, type TransportConfig } from '../workers/transport.js';

export type CreateQuoteBody =
  paths['/v1/worker/jobs/{jobId}/quotes']['post']['requestBody']['content']['application/json'];
export type Quote =
  paths['/v1/quotes/{id}']['get']['responses'][200]['content']['application/json'];
export type QuoteLineItem = Quote['lineItems'][number];

export interface QuotesApi {
  submit(jobId: string, body: CreateQuoteBody, idempotencyKey: string): Promise<Quote>;
  get(id: string): Promise<Quote>;
}

export function createQuotesApi(transport: Transport): QuotesApi {
  return {
    submit: (jobId, body, idempotencyKey) =>
      transport<Quote>({
        method: 'POST',
        path: `/v1/worker/jobs/${encodeURIComponent(jobId)}/quotes`,
        body,
        idempotencyKey,
      }),
    get: (id) =>
      transport<Quote>({ method: 'GET', path: `/v1/quotes/${encodeURIComponent(id)}` }),
  };
}

export function quotesApiFromConfig(config: TransportConfig): QuotesApi {
  return createQuotesApi(createTransport(config));
}
