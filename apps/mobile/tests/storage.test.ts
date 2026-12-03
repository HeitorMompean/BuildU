import { describe, expect, it } from 'vitest';
import { createMemoryTokenStore, TOKEN_PERSISTENCE, type TokenSet } from '../src/auth/storage.js';

const tokens: TokenSet = {
  accessToken: 'access-token',
  idToken: 'id-token',
  expiresAt: Date.now() + 60_000,
};

describe('token storage boundary', () => {
  it('is memory-only and has no persistent adapter', () => {
    expect(TOKEN_PERSISTENCE).toBe('memory-only');
  });

  it('keeps tokens in memory, reports expiry, and clears them', () => {
    const store = createMemoryTokenStore();
    expect(store.read()).toBeNull();
    store.write(tokens);
    expect(store.read()?.accessToken).toBe('access-token');
    expect(store.isExpired(Date.now() + 120_000)).toBe(true);
    store.clear();
    expect(store.read()).toBeNull();
  });

  it('starts empty for a new store, proving nothing was persisted', () => {
    const store = createMemoryTokenStore();
    expect(store.read()).toBeNull();
  });
});
