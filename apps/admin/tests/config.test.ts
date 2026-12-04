import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  issuerFor,
  readAdminConfig,
  requireIdentityConfig,
} from '../src/server/config.js';

const complete = {
  ADMIN_ORIGIN: 'https://admin.example.com',
  COGNITO_REGION: 'eu-west-1',
  COGNITO_ADMIN_POOL_ID: 'eu-west-1_ABC',
  COGNITO_ADMIN_CLIENT_ID: 'client',
  COGNITO_ADMIN_DOMAIN: 'https://admin.auth.example.com',
  ADMIN_SESSION_SECRET: 'a-secret-that-is-at-least-32-characters',
};

describe('admin configuration', () => {
  it('parses an incomplete environment without inventing identifiers', () => {
    const config = readAdminConfig({});
    expect(config.appEnv).toBe('staging');
    expect(config.appleTeamId).toBeUndefined();
    expect(config.cognitoAdminPoolId).toBeUndefined();
  });

  it('refuses to start sign-in and names the missing variables', () => {
    try {
      requireIdentityConfig(readAdminConfig({ COGNITO_REGION: 'eu-west-1' }));
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).missing).toContain('ADMIN_SESSION_SECRET');
      expect((error as ConfigError).missing).not.toContain('COGNITO_REGION');
    }
  });

  it('derives the admin issuer from pool and region', () => {
    expect(issuerFor({ cognitoRegion: 'eu-west-1', cognitoAdminPoolId: 'eu-west-1_ABC' })).toBe(
      'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ABC',
    );
  });

  it('rejects a short session secret', () => {
    expect(() => readAdminConfig({ ...complete, ADMIN_SESSION_SECRET: 'short' })).toThrow();
  });

  it('accepts a complete identity configuration', () => {
    expect(requireIdentityConfig(readAdminConfig(complete)).cognitoAdminClientId).toBe('client');
  });
});
