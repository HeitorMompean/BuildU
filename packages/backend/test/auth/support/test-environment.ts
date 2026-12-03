// R03-C test support: wires a token service and auth service to a local JWKS.
import { CognitoTokenService } from '../../../src/providers/cognito/cognito-token.service.js';
import type { CognitoConfig } from '../../../src/providers/cognito/cognito.config.js';
import { AuthService } from '../../../src/modules/auth/auth.service.js';
import { FakeAccountLookup } from './accounts.js';
import { HttpJwksCache, JwksHttpServer, createTestKeys, type TestKeys } from './cognito-testkit.js';

export interface AuthTestEnvironment {
  readonly keys: TestKeys;
  readonly server: JwksHttpServer;
  readonly cache: HttpJwksCache;
  readonly config: CognitoConfig;
  readonly tokenService: CognitoTokenService;
  readonly authService: AuthService;
  readonly lookup: FakeAccountLookup;
  readonly customerIssuer: string;
  readonly adminIssuer: string;
  readonly customerClientId: string;
  readonly adminClientId: string;
  stop(): Promise<void>;
}

export async function createAuthTestEnvironment(): Promise<AuthTestEnvironment> {
  const keys = createTestKeys();
  const server = new JwksHttpServer({ keys: [keys.jwk] });
  await server.start();

  const customerIssuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_CustomerPool';
  const adminIssuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_AdminPool';
  const customerClientId = 'customer-client-id';
  const adminClientId = 'admin-client-id';

  const config: CognitoConfig = {
    customer: {
      userPoolId: 'us-east-1_CustomerPool',
      clientId: customerClientId,
      issuer: customerIssuer,
      jwksUri: server.endpoint,
    },
    admin: {
      userPoolId: 'us-east-1_AdminPool',
      clientId: adminClientId,
      issuer: adminIssuer,
      jwksUri: server.endpoint,
    },
  };

  const cache = new HttpJwksCache(server);
  const tokenService = new CognitoTokenService(config, { jwksCache: cache });
  const lookup = new FakeAccountLookup();
  const authService = new AuthService(tokenService, lookup);

  return {
    keys,
    server,
    cache,
    config,
    tokenService,
    authService,
    lookup,
    customerIssuer,
    adminIssuer,
    customerClientId,
    adminClientId,
    stop: () => server.stop(),
  };
}
