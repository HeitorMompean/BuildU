/**
 * Token storage boundary.
 *
 * `expo-secure-store` is not a dependency in this round, and dependencies may
 * not be added. Tokens therefore live in process memory only: they survive
 * navigation but not a reload, and they are never written to unencrypted
 * storage (AsyncStorage, localStorage, files, or logs). Introducing encrypted
 * persistence is a deliberate later dependency decision; until then this
 * module is the single place that would change.
 */
export const TOKEN_PERSISTENCE = 'memory-only' as const;

export interface TokenSet {
  readonly accessToken: string;
  readonly idToken: string;
  readonly refreshToken?: string;
  /** Epoch milliseconds. */
  readonly expiresAt: number;
}

export interface TokenStore {
  read(): TokenSet | null;
  write(tokens: TokenSet): void;
  clear(): void;
  isExpired(now?: number): boolean;
}

export function createMemoryTokenStore(): TokenStore {
  let current: TokenSet | null = null;
  return {
    read: () => current,
    write: (tokens) => {
      current = tokens;
    },
    clear: () => {
      current = null;
    },
    isExpired: (now = Date.now()) => current !== null && current.expiresAt <= now,
  };
}

export const tokenStore: TokenStore = createMemoryTokenStore();
