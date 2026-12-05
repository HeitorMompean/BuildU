import { createHash, createHmac } from 'node:crypto';

/**
 * AWS Signature Version 4 query-string presigning.
 *
 * `@aws-sdk/s3-request-presigner` is not a dependency of this workspace and
 * this round's lease forbids adding one, so the presignature is built directly
 * from the published SigV4 algorithm. Only Node built-ins are used and the
 * clock is injected, which keeps the signature deterministic in tests.
 *
 * Presigned requests sign `UNSIGNED-PAYLOAD`; integrity of the uploaded bytes
 * is established separately by the completion checksum, and the URL is
 * constrained by signing `Content-Type` and `Content-Length` when provided.
 */

export interface AwsCredentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string;
}

export interface PresignS3Input {
  /** S3 origin, for example `https://s3.eu-west-2.amazonaws.com`. */
  readonly origin: string;
  /** Value of the HTTP `Host` header, including a bucket prefix if virtual-hosted. */
  readonly host: string;
  /** Already percent-encoded absolute path, for example `/bucket/key`. */
  readonly canonicalUri: string;
  readonly region: string;
  readonly method: 'GET' | 'PUT';
  readonly expiresInSeconds: number;
  readonly now: Date;
  readonly credentials: AwsCredentials;
  /**
   * Extra headers that become part of the signature. Values must match what
   * the client sends exactly.
   */
  readonly headers?: Readonly<Record<string, string>>;
}

export interface PresignedS3Request {
  readonly url: string;
  readonly expiresAt: string;
  readonly requiredHeaders: Readonly<Record<string, string>>;
}

/** Short-lived by construction: no signed URL may outlive fifteen minutes. */
export const MAX_PRESIGN_SECONDS = 900;

const ALGORITHM = 'AWS4-HMAC-SHA256';
const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD';
const SERVICE = 's3';

/** RFC 3986 encoding, as SigV4 requires (encodeURIComponent leaves some marks). */
export function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function amzDate(now: Date): string {
  return now.toISOString().replace(/[:-]|\.\d{3}/g, '');
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac('sha256', key).update(value, 'utf8').digest();
}

function signingKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
): Buffer {
  const dateKey = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const regionKey = hmac(dateKey, region);
  const serviceKey = hmac(regionKey, SERVICE);
  return hmac(serviceKey, 'aws4_request');
}

function assertCredentials(credentials: AwsCredentials): void {
  if (!credentials.accessKeyId || !credentials.secretAccessKey) {
    throw new RangeError('AWS credentials are required to presign an S3 request');
  }
}

/**
 * Builds a presigned S3 URL. Rejects expiries above 900 seconds so a caller
 * cannot mint a long-lived URL from this helper.
 */
export function presignS3Url(input: PresignS3Input): PresignedS3Request {
  if (
    !Number.isInteger(input.expiresInSeconds) ||
    input.expiresInSeconds < 1 ||
    input.expiresInSeconds > MAX_PRESIGN_SECONDS
  ) {
    throw new RangeError(
      `expiresInSeconds must be an integer between 1 and ${MAX_PRESIGN_SECONDS}`,
    );
  }
  if (!input.canonicalUri.startsWith('/')) {
    throw new RangeError('canonicalUri must be an absolute path');
  }
  assertCredentials(input.credentials);

  const origin = new URL(input.origin);
  const timestamp = amzDate(input.now);
  const dateStamp = timestamp.slice(0, 8);
  const scope = `${dateStamp}/${input.region}/${SERVICE}/aws4_request`;

  const extraHeaders = Object.entries(input.headers ?? {}).map(
    ([name, value]) => [name.toLowerCase(), value.trim()] as const,
  );
  const headerNames = [...extraHeaders.map(([name]) => name), 'host'].sort();
  const signedHeaders = headerNames.join(';');
  const canonicalHeaders =
    headerNames
      .map((name) => {
        const extra = extraHeaders.find(([header]) => header === name);
        const value = name === 'host' ? input.host : (extra?.[1] ?? '');
        return `${name}:${value}\n`;
      })
      .join('');

  const query: Array<readonly [string, string]> = [
    ['X-Amz-Algorithm', ALGORITHM],
    ['X-Amz-Credential', `${input.credentials.accessKeyId}/${scope}`],
    ['X-Amz-Date', timestamp],
    ['X-Amz-Expires', String(input.expiresInSeconds)],
    ['X-Amz-SignedHeaders', signedHeaders],
  ];
  if (input.credentials.sessionToken !== undefined) {
    query.push(['X-Amz-Security-Token', input.credentials.sessionToken]);
  }

  const canonicalQuery = query
    .map(([name, value]) => `${encodeRfc3986(name)}=${encodeRfc3986(value)}`)
    .sort()
    .join('&');

  const canonicalRequest = [
    input.method,
    input.canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    UNSIGNED_PAYLOAD,
  ].join('\n');

  const stringToSign = [
    ALGORITHM,
    timestamp,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signature = createHmac(
    'sha256',
    signingKey(input.credentials.secretAccessKey, dateStamp, input.region),
  )
    .update(stringToSign, 'utf8')
    .digest('hex');

  const url = `${origin.protocol}//${input.host}${input.canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  const expiresAt = new Date(
    input.now.getTime() + input.expiresInSeconds * 1000,
  ).toISOString();

  const requiredHeaders: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.headers ?? {})) {
    requiredHeaders[name] = value;
  }

  return { url, expiresAt, requiredHeaders };
}
