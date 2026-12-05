import { createClient } from '@hs/api-client';
import { env } from '../config/env.js';
import { tokenStore } from '../auth/storage.js';

/**
 * One typed client for the whole app. The token getter reads the in-memory
 * session, so no caller has to handle tokens or duplicate DTOs.
 */
export function createAuthenticatedClient(
  getToken: () => Promise<string | null> = async () => tokenStore.read()?.accessToken ?? null,
  baseUrl: string = env.apiUrl,
) {
  return createClient({ baseUrl, getToken });
}

export const api = createAuthenticatedClient();
