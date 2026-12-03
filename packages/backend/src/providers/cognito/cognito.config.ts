// R03-C: Cognito pool configuration. Only configuration *names* are read here;
// no pool id, client id, or secret value is ever committed. Customer/worker and
// admin pools are separate by construction (docs/architecture/system-architecture.md §8).

export interface CognitoPoolConfig {
  readonly userPoolId: string;
  readonly clientId: string;
  /** Cognito issuer derived from the pool id's region prefix. */
  readonly issuer: string;
  /** JWKS endpoint; overridable only for tests/local verification. */
  readonly jwksUri: string;
}

export interface CognitoConfig {
  readonly customer: CognitoPoolConfig;
  readonly admin: CognitoPoolConfig;
}

export type CognitoEnv = Record<string, string | undefined>;

export const COGNITO_ENV_NAMES = {
  customerPoolId: 'COGNITO_CUSTOMER_POOL_ID',
  customerClientId: 'COGNITO_CUSTOMER_CLIENT_ID',
  customerJwksUri: 'COGNITO_CUSTOMER_JWKS_URI',
  adminPoolId: 'COGNITO_ADMIN_POOL_ID',
  adminClientId: 'COGNITO_ADMIN_CLIENT_ID',
  adminJwksUri: 'COGNITO_ADMIN_JWKS_URI',
} as const;

export class CognitoConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CognitoConfigError';
  }
}

function poolConfig(
  env: CognitoEnv,
  poolIdName: string,
  clientIdName: string,
  jwksUriName: string,
): CognitoPoolConfig | null {
  const userPoolId = env[poolIdName]?.trim();
  const clientId = env[clientIdName]?.trim();
  if (!userPoolId || !clientId) return null;

  const region = userPoolId.split('_')[0];
  if (!region || region === userPoolId) {
    throw new CognitoConfigError(`${poolIdName} must look like "<region>_<id>"`);
  }
  const issuer = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;
  return {
    userPoolId,
    clientId,
    issuer,
    jwksUri: env[jwksUriName]?.trim() || `${issuer}/.well-known/jwks.json`,
  };
}

/**
 * Loads both pool configurations. Returns null when the environment does not
 * provide them yet, so importing/booting the module never requires secrets.
 * A deliberate misconfiguration (same pool or client for both realms) throws.
 */
export function loadCognitoConfig(env: CognitoEnv = process.env): CognitoConfig | null {
  const customer = poolConfig(
    env,
    COGNITO_ENV_NAMES.customerPoolId,
    COGNITO_ENV_NAMES.customerClientId,
    COGNITO_ENV_NAMES.customerJwksUri,
  );
  const admin = poolConfig(
    env,
    COGNITO_ENV_NAMES.adminPoolId,
    COGNITO_ENV_NAMES.adminClientId,
    COGNITO_ENV_NAMES.adminJwksUri,
  );
  if (!customer || !admin) return null;
  if (customer.userPoolId === admin.userPoolId || customer.clientId === admin.clientId) {
    throw new CognitoConfigError(
      'Admin and customer/worker Cognito pools and clients must be separate',
    );
  }
  return { customer, admin };
}
