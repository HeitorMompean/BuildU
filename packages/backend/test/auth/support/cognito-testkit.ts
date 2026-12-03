// R03-C test support: synthetic Cognito keys, signed tokens, and a real
// local HTTP JWKS endpoint. Nothing here talks to AWS.
import { createHmac, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FetchError, KidNotFoundInJwksError } from 'aws-jwt-verify/error';
import type { Jwk, Jwks, JwksCache, JwkWithKid } from 'aws-jwt-verify/jwk';
import type { DecomposedJwt } from 'aws-jwt-verify/jwt';

export interface TestKeys {
  readonly privateKey: KeyObject;
  readonly publicPem: string;
  readonly jwk: Jwk;
}

export function createTestKeys(kid = 'test-key'): TestKeys {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' }) as Jwk;
  return {
    privateKey,
    publicPem: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
    jwk: { ...jwk, kid, alg: 'RS256', use: 'sig' },
  };
}

const b64url = (value: Buffer | string): string => Buffer.from(value).toString('base64url');

export interface MintOptions {
  readonly keys: TestKeys;
  readonly issuer: string;
  readonly clientId: string;
  readonly subject?: string;
  readonly tokenUse?: 'access' | 'id';
  readonly expiresInSeconds?: number;
  readonly kid?: string;
  readonly alg?: 'RS256' | 'none' | 'HS256';
  readonly extraClaims?: Record<string, unknown>;
  readonly now?: number;
}

/** Mints a JWT with the requested header algorithm for negative tests. */
export function mintToken(options: MintOptions): string {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const header = { alg: options.alg ?? 'RS256', kid: options.kid ?? 'test-key', typ: 'JWT' };
  const payload = {
    sub: options.subject ?? 'subject-1',
    iss: options.issuer,
    client_id: options.clientId,
    token_use: options.tokenUse ?? 'access',
    username: 'synthetic-user',
    scope: 'openid profile',
    version: 2,
    iat: now,
    auth_time: now,
    exp: now + (options.expiresInSeconds ?? 300),
    jti: '5f0f2f2f-0000-4000-8000-000000000001',
    origin_jti: '5f0f2f2f-0000-4000-8000-000000000002',
    ...options.extraClaims,
  };

  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  switch (options.alg ?? 'RS256') {
    case 'none':
      return `${signingInput}.`;
    case 'HS256': {
      const signature = createHmac('sha256', options.keys.publicPem).update(signingInput).digest();
      return `${signingInput}.${b64url(signature)}`;
    }
    default:
      return `${signingInput}.${b64url(sign('RSA-SHA256', Buffer.from(signingInput), options.keys.privateKey))}`;
  }
}

/** A real HTTP server serving one JWKS, with failure injection and hit counting. */
export class JwksHttpServer {
  private server: Server | null = null;
  private listeningUrl = '';
  readonly keys: Jwk[];
  hits = 0;
  failing = false;

  constructor(jwks: Jwks) {
    this.keys = [...jwks.keys];
  }

  get endpoint(): string {
    if (!this.listeningUrl) throw new Error('JWKS server is not started');
    return this.listeningUrl;
  }

  async start(): Promise<string> {
    this.server = createServer((request, response) => {
      this.hits += 1;
      if (this.failing) {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ message: 'synthetic JWKS outage' }));
        return;
      }
      if (request.url !== '/.well-known/jwks.json') {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ keys: this.keys }));
    });
    await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve));
    const address = this.server.address() as AddressInfo;
    this.listeningUrl = `http://127.0.0.1:${address.port}/.well-known/jwks.json`;
    return this.listeningUrl;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve, reject) =>
      this.server?.close((error) => (error ? reject(error) : resolve())),
    );
    this.server = null;
  }
}

/**
 * JwksCache that fetches from the local HTTP server. aws-jwt-verify's default
 * fetcher is HTTPS-only, so tests inject this cache; it mirrors the library's
 * cache semantics (positive caching, concurrent-fetch dedupe, no negative
 * caching) and counts fetches so caching and retry bounds are observable.
 */
export class HttpJwksCache implements JwksCache {
  private cached: Jwks | null = null;
  private inFlight: Promise<Jwks> | null = null;

  constructor(private readonly server: JwksHttpServer) {}

  addJwks(_jwksUri: string, jwks: Jwks): void {
    this.cached = jwks;
  }

  async getJwks(_jwksUri: string): Promise<Jwks> {
    if (this.cached) return this.cached;
    if (this.inFlight) return this.inFlight;
    this.inFlight = fetch(this.server.endpoint)
      .then(async (response) => {
        if (!response.ok) {
          throw new FetchError(this.server.endpoint, `HTTP ${response.status}`);
        }
        return (await response.json()) as Jwks;
      })
      .then((jwks) => {
        this.cached = jwks;
        return jwks;
      })
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  }

  getCachedJwk(jwksUri: string, decomposedJwt: DecomposedJwt): JwkWithKid {
    if (!this.cached) throw new FetchError(jwksUri, 'JWKS is not cached');
    return this.findKey(this.cached, decomposedJwt, jwksUri);
  }

  async getJwk(jwksUri: string, decomposedJwt: DecomposedJwt): Promise<JwkWithKid> {
    const jwks = await this.getJwks(jwksUri);
    return this.findKey(jwks, decomposedJwt, jwksUri);
  }

  private findKey(jwks: Jwks, decomposedJwt: DecomposedJwt, jwksUri: string): JwkWithKid {
    const kid = decomposedJwt.header.kid;
    const key = jwks.keys.find((candidate) => candidate.kid === kid);
    if (!key) throw new KidNotFoundInJwksError(`No key ${String(kid)} in ${jwksUri}`);
    return key as JwkWithKid;
  }
}
