import { z } from 'zod';

/**
 * Server-only configuration. Nothing here may be exposed to the browser; the
 * admin session and Cognito values stay on the server.
 */
const schema = z.object({
  appEnv: z.enum(['development', 'staging', 'production']).default('staging'),
  adminOrigin: z.string().url().optional(),
  apiBaseUrl: z.string().url().optional(),
  cognitoRegion: z.string().min(1).optional(),
  cognitoAdminPoolId: z.string().min(1).optional(),
  cognitoAdminClientId: z.string().min(1).optional(),
  cognitoDomain: z.string().url().optional(),
  sessionSecret: z.string().min(32).optional(),
  sentryDsn: z.string().url().optional(),
  appleTeamId: z.string().min(1).optional(),
  iosBundleId: z.string().min(1).optional(),
  androidPackage: z.string().min(1).optional(),
  androidCertSha256: z.string().min(1).optional(),
});

export type AdminConfig = z.infer<typeof schema>;

export function readAdminConfig(source: Record<string, string | undefined> = process.env): AdminConfig {
  return schema.parse({
    appEnv: source['APP_ENV'] ?? undefined,
    adminOrigin: source['ADMIN_ORIGIN'] ?? undefined,
    apiBaseUrl: source['API_BASE_URL'] ?? undefined,
    cognitoRegion: source['COGNITO_REGION'] ?? undefined,
    cognitoAdminPoolId: source['COGNITO_ADMIN_POOL_ID'] ?? undefined,
    cognitoAdminClientId: source['COGNITO_ADMIN_CLIENT_ID'] ?? undefined,
    cognitoDomain: source['COGNITO_ADMIN_DOMAIN'] ?? undefined,
    sessionSecret: source['ADMIN_SESSION_SECRET'] ?? undefined,
    sentryDsn: source['SENTRY_DSN'] ?? undefined,
    appleTeamId: source['APPLE_TEAM_ID'] ?? undefined,
    iosBundleId: source['IOS_BUNDLE_ID'] ?? undefined,
    androidPackage: source['ANDROID_PACKAGE'] ?? undefined,
    androidCertSha256: source['ANDROID_CERT_SHA256'] ?? undefined,
  });
}

export const adminConfig: AdminConfig = readAdminConfig();

export function identityConfigured(config: AdminConfig = adminConfig): boolean {
  return Boolean(
    config.cognitoRegion &&
      config.cognitoAdminPoolId &&
      config.cognitoAdminClientId &&
      config.cognitoDomain &&
      config.sessionSecret,
  );
}

export class ConfigError extends Error {
  constructor(readonly missing: string[]) {
    super(`admin identity configuration missing: ${missing.join(', ')}`);
    this.name = 'ConfigError';
  }
}

export interface ResolvedIdentity {
  readonly cognitoRegion: string;
  readonly cognitoAdminPoolId: string;
  readonly cognitoAdminClientId: string;
  readonly cognitoDomain: string;
  readonly sessionSecret: string;
  readonly adminOrigin: string;
}

export function requireIdentityConfig(config: AdminConfig = adminConfig): ResolvedIdentity {
  const missing = [
    ['COGNITO_REGION', config.cognitoRegion],
    ['COGNITO_ADMIN_POOL_ID', config.cognitoAdminPoolId],
    ['COGNITO_ADMIN_CLIENT_ID', config.cognitoAdminClientId],
    ['COGNITO_ADMIN_DOMAIN', config.cognitoDomain],
    ['ADMIN_SESSION_SECRET', config.sessionSecret],
    ['ADMIN_ORIGIN', config.adminOrigin],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => String(name));
  if (missing.length > 0) throw new ConfigError(missing);
  return {
    cognitoRegion: config.cognitoRegion as string,
    cognitoAdminPoolId: config.cognitoAdminPoolId as string,
    cognitoAdminClientId: config.cognitoAdminClientId as string,
    cognitoDomain: config.cognitoDomain as string,
    sessionSecret: config.sessionSecret as string,
    adminOrigin: config.adminOrigin as string,
  };
}

export function issuerFor(config: Pick<AdminConfig, 'cognitoRegion' | 'cognitoAdminPoolId'>): string {
  return `https://cognito-idp.${config.cognitoRegion}.amazonaws.com/${config.cognitoAdminPoolId}`;
}
