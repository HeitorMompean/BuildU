import { useMemo } from 'react';

import { useAuth } from '../../auth/auth-provider.js';
import { env } from '../../config/env.js';
import { createBookingsApi, type BookingsApi } from '../bookings/api.js';
import { createMatchingApi, type MatchingApi } from '../matching/api.js';
import { createQuotesApi, type QuotesApi } from '../quotes/api.js';
import { createWorkerApi, type WorkerApi } from './api.js';
import { createTransport } from './transport.js';

export interface WorkerApis {
  readonly profile: WorkerApi;
  readonly matching: MatchingApi;
  readonly quotes: QuotesApi;
  readonly bookings: BookingsApi;
}

/**
 * Builds the worker API surface for the signed-in session. The token is read
 * per request so a refreshed session is picked up without rebuilding callers.
 */
export function useWorkerApis(): WorkerApis {
  const { token } = useAuth();
  return useMemo(() => {
    const transport = createTransport({
      baseUrl: env.apiUrl,
      getToken: async () => token,
    });
    return {
      profile: createWorkerApi(transport),
      matching: createMatchingApi(transport),
      quotes: createQuotesApi(transport),
      bookings: createBookingsApi(transport),
    };
  }, [token]);
}
