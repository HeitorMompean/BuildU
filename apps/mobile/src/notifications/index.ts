/**
 * Push registration (R09-M).
 *
 * The Expo notifications module is not a dependency of this workspace, and
 * adding one needs the ROOT lease. This module therefore owns the behaviour —
 * permission, token, duplicate registration, refresh, logout removal — behind
 * a `PushRegistrar` port. The app shell injects the Expo-backed registrar with
 * `setPushRegistrar`; without one, the UI reports push as unavailable rather
 * than pretending it is enabled.
 */
export type PushPermission = 'granted' | 'denied' | 'undetermined' | 'unavailable';
export type PushPlatform = 'ios' | 'android';

export interface PushRegistrar {
  getPermission(): Promise<PushPermission>;
  requestPermission(): Promise<PushPermission>;
  getDeviceToken(): Promise<string | null>;
}

export interface PushDeviceClient {
  registerDevice(
    id: string,
    input: { platform: PushPlatform; token: string; appVersion: string },
  ): Promise<{ id: string; version: number }>;
  unregisterDevice(id: string): Promise<void>;
}

/** Backed by OS keychain/keystore in the app shell; never a plain file. */
export interface PushStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export type PushRegistrationStatus =
  | 'registered'
  | 'denied'
  | 'unavailable'
  | 'conflict'
  | 'failed';

export interface PushRegistrationResult {
  readonly status: PushRegistrationStatus;
  readonly deviceId: string | null;
  readonly code: string | null;
}

export const DEVICE_ID_KEY = 'hs.push.deviceId';
export const TOKEN_KEY = 'hs.push.token';

let injectedRegistrar: PushRegistrar | null = null;

/** Called once by the app shell when the Expo notifications module is loaded. */
export function setPushRegistrar(registrar: PushRegistrar | null): void {
  injectedRegistrar = registrar;
}

export function getPushRegistrar(): PushRegistrar | null {
  return injectedRegistrar;
}

/** Storage used when the shell has not supplied a secure implementation yet. */
export function createMemoryPushStorage(): PushStorage {
  const values = new Map<string, string>();
  return {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
    async remove(key) {
      values.delete(key);
    },
  };
}

export function createDeviceId(randomUuid?: () => string): string {
  if (randomUuid) return randomUuid();
  const cryptoApi = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
  // v4-shaped fallback for runtimes without Web Crypto. Randomness here only
  // needs to avoid collisions between a user's devices, not be cryptographic.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16);
    const nibble = char === 'x' ? value : (value & 0x3) | 0x8;
    return nibble.toString(16);
  });
}

export interface PushRegistrationDependencies {
  readonly registrar: PushRegistrar;
  readonly client: PushDeviceClient;
  readonly storage: PushStorage;
  readonly platform: PushPlatform;
  readonly appVersion: string;
  readonly newDeviceId?: () => string;
}

export interface PushRegistration {
  register(): Promise<PushRegistrationResult>;
  refreshToken(token: string): Promise<PushRegistrationResult>;
  clear(): Promise<void>;
}

/**
 * Registration is idempotent: the persisted device id is reused for the same
 * install, and the server treats a repeated token as a refresh of the existing
 * row. A token owned by another account is reported as a conflict and never
 * retried automatically.
 */
export function createPushRegistration(deps: PushRegistrationDependencies): PushRegistration {
  const deviceId = (): string => deps.newDeviceId?.() ?? createDeviceId();

  async function store(device: { id: string; token: string }): Promise<void> {
    await deps.storage.set(DEVICE_ID_KEY, device.id);
    await deps.storage.set(TOKEN_KEY, device.token);
  }

  async function send(id: string, token: string): Promise<PushRegistrationResult> {
    try {
      const registered = await deps.client.registerDevice(id, {
        platform: deps.platform,
        token,
        appVersion: deps.appVersion,
      });
      await store({ id: registered.id, token });
      return { status: 'registered', deviceId: registered.id, code: null };
    } catch (error) {
      const code = errorCode(error);
      if (code === 'DEVICE_TOKEN_CONFLICT' || code === 'DEVICE_ID_CONFLICT') {
        return { status: 'conflict', deviceId: null, code };
      }
      return { status: 'failed', deviceId: null, code };
    }
  }

  return {
    async register() {
      let permission = await deps.registrar.getPermission();
      if (permission === 'undetermined') permission = await deps.registrar.requestPermission();
      if (permission === 'denied') return { status: 'denied', deviceId: null, code: null };
      if (permission !== 'granted') return { status: 'unavailable', deviceId: null, code: null };

      const token = await deps.registrar.getDeviceToken();
      if (!token) return { status: 'unavailable', deviceId: null, code: null };

      const id = (await deps.storage.get(DEVICE_ID_KEY)) ?? deviceId();
      return send(id, token);
    },

    /** OS token rotation keeps the same device row and refreshes its cipher. */
    async refreshToken(token: string) {
      if (!token) return { status: 'unavailable', deviceId: null, code: null };
      const id = (await deps.storage.get(DEVICE_ID_KEY)) ?? deviceId();
      return send(id, token);
    },

    /**
     * Logout must always clear local state. The server call is best effort:
     * a failed unregister leaves a stale device that the next sign-in
     * re-registers, which is better than trapping the user in a session.
     */
    async clear() {
      const id = await deps.storage.get(DEVICE_ID_KEY);
      const token = await deps.storage.get(TOKEN_KEY);
      try {
        if (id && token) await deps.client.unregisterDevice(id);
      } catch {
        // Deliberately ignored; local state is removed below regardless.
      }
      await deps.storage.remove(DEVICE_ID_KEY);
      await deps.storage.remove(TOKEN_KEY);
    },
  };
}

/** Reads a safe error code; never surfaces a provider or response body. */
export function errorCode(error: unknown): string | null {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && /^[A-Z0-9_]{3,64}$/.test(code)) return code;
  }
  return null;
}
