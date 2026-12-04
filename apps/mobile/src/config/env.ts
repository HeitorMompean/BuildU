import { z } from 'zod';

/**
 * Only `EXPO_PUBLIC_*` values belong here. They are embedded in the client
 * bundle, so this schema must never gain a secret.
 */
const publicUrl = z.string().url();

export const envSchema = z.object({
  appEnv: z.enum(['development', 'staging', 'production']).default('staging'),
  apiUrl: publicUrl.default('https://api-staging.example.com'),
  linksUrl: publicUrl.default('https://links-staging.example.com'),
  cognitoRegion: z.string().min(1).optional(),
  cognitoClientId: z.string().min(1).optional(),
  cognitoDomain: publicUrl.optional(),
  sentryDsn: publicUrl.optional(),
});

export type MobileEnv = z.infer<typeof envSchema>;

/**
 * Parses at startup so a malformed value fails loudly instead of producing a
 * client that silently talks to the wrong host. Missing optional identity
 * values keep the app bootable but leave the session unavailable (fail closed).
 */
export function readEnv(source: Record<string, string | undefined> = process.env): MobileEnv {
  return envSchema.parse({
    appEnv: source['EXPO_PUBLIC_APP_ENV'] ?? undefined,
    apiUrl: source['EXPO_PUBLIC_API_URL'] ?? undefined,
    linksUrl: source['EXPO_PUBLIC_LINKS_URL'] ?? undefined,
    cognitoRegion: source['EXPO_PUBLIC_COGNITO_REGION'] ?? undefined,
    cognitoClientId: source['EXPO_PUBLIC_COGNITO_CLIENT_ID'] ?? undefined,
    cognitoDomain: source['EXPO_PUBLIC_COGNITO_DOMAIN'] ?? undefined,
    sentryDsn: source['EXPO_PUBLIC_SENTRY_DSN'] ?? undefined,
  });
}

export function hasCognitoConfig(env: MobileEnv): boolean {
  return Boolean(env.cognitoRegion && env.cognitoClientId);
}

export const env: MobileEnv = readEnv();
