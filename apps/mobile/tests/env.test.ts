import { describe, expect, it } from 'vitest';
import { envSchema, readEnv } from '../src/config/env.js';

describe('mobile runtime configuration', () => {
  it('applies safe defaults for a bare environment', () => {
    const env = readEnv({});
    expect(env.appEnv).toBe('staging');
    expect(env.apiUrl).toBe('https://api-staging.example.com');
    expect(env.cognitoRegion).toBeUndefined();
  });

  it('accepts a fully configured public environment', () => {
    const env = readEnv({
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_API_URL: 'https://api.example.com',
      EXPO_PUBLIC_COGNITO_REGION: 'eu-west-1',
      EXPO_PUBLIC_COGNITO_CLIENT_ID: 'client-id',
    });
    expect(env.appEnv).toBe('production');
    expect(env.cognitoClientId).toBe('client-id');
  });

  it('rejects a malformed api url instead of silently using it', () => {
    expect(() => readEnv({ EXPO_PUBLIC_API_URL: 'not-a-url' })).toThrow();
  });

  it('rejects an unknown app environment', () => {
    expect(() => envSchema.parse({ appEnv: 'qa' })).toThrow();
  });
});
