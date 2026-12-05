import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

import type { AwsCredentials } from './sigv4.js';
import { encodeRfc3986, presignS3Url } from './sigv4.js';
import {
  type PresignRequest,
  type PresignedRequest,
  type StoragePort,
  StorageUnavailableError,
  type StoredObjectHead,
} from './storage.port.js';

export interface S3StorageOptions {
  readonly bucket: string;
  readonly region: string;
  /** Overrides the AWS endpoint, for example a local S3-compatible service. */
  readonly endpoint?: string;
  /** Path-style addressing is required by most S3-compatible emulators. */
  readonly forcePathStyle?: boolean;
  readonly credentials?: AwsCredentials;
  readonly now?: () => Date;
}

function isNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const record = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return (
    record.name === 'NotFound' ||
    record.name === 'NoSuchKey' ||
    record.$metadata?.httpStatusCode === 404
  );
}

/**
 * Private S3 adapter. Every object stays private: uploads and downloads are
 * short-lived presigned requests, and the bucket policy (infrastructure) must
 * additionally block public access.
 */
export class S3Storage implements StoragePort {
  private readonly bucket: string;
  private readonly region: string;
  private readonly client: S3Client;
  private readonly credentials: AwsCredentials | undefined;
  private readonly endpoint: string;
  private readonly forcePathStyle: boolean;
  private readonly now: () => Date;

  constructor(options: S3StorageOptions) {
    if (!options.bucket) throw new StorageUnavailableError('S3 bucket is not configured');
    this.bucket = options.bucket;
    this.region = options.region;
    this.credentials = options.credentials;
    this.forcePathStyle = options.forcePathStyle ?? false;
    this.now = options.now ?? (() => new Date());
    this.endpoint =
      options.endpoint ?? `https://s3.${options.region}.amazonaws.com`;
    this.client = new S3Client({
      region: options.region,
      ...(options.endpoint !== undefined ? { endpoint: options.endpoint } : {}),
      ...(this.forcePathStyle ? { forcePathStyle: true } : {}),
      ...(options.credentials !== undefined
        ? {
            credentials: {
              accessKeyId: options.credentials.accessKeyId,
              secretAccessKey: options.credentials.secretAccessKey,
              ...(options.credentials.sessionToken !== undefined
                ? { sessionToken: options.credentials.sessionToken }
                : {}),
            },
          }
        : {}),
    });
  }

  async putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: bytes,
          ContentType: contentType,
          ContentLength: bytes.byteLength,
        }),
      );
    } catch (error) {
      throw storageFailure('put', error);
    }
  }

  async getObject(key: string): Promise<Uint8Array | null> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      if (response.Body === undefined) return null;
      return await response.Body.transformToByteArray();
    } catch (error) {
      if (isNotFound(error)) return null;
      throw storageFailure('get', error);
    }
  }

  async headObject(key: string): Promise<StoredObjectHead | null> {
    try {
      const response = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return {
        contentLength: response.ContentLength ?? 0,
        contentType: response.ContentType ?? null,
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw storageFailure('head', error);
    }
  }

  async deleteObject(key: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
      );
    } catch (error) {
      throw storageFailure('delete', error);
    }
  }

  async presignUpload(request: PresignRequest): Promise<PresignedRequest> {
    return this.presign('PUT', request);
  }

  async presignDownload(request: PresignRequest): Promise<PresignedRequest> {
    return this.presign('GET', request);
  }

  private presign(method: 'GET' | 'PUT', request: PresignRequest): PresignedRequest {
    if (this.credentials === undefined) {
      throw new StorageUnavailableError(
        'explicit AWS credentials are required to presign media requests',
      );
    }
    const endpoint = new URL(this.endpoint);
    const encodedKey = request.key.split('/').map(encodeRfc3986).join('/');
    const host = this.forcePathStyle
      ? endpoint.host
      : `${this.bucket}.${endpoint.host}`;
    const canonicalUri = this.forcePathStyle
      ? `/${encodeRfc3986(this.bucket)}/${encodedKey}`
      : `/${encodedKey}`;

    const headers: Record<string, string> = {};
    if (request.contentType !== undefined) headers['Content-Type'] = request.contentType;
    if (request.contentLength !== undefined) {
      headers['Content-Length'] = String(request.contentLength);
    }

    return presignS3Url({
      origin: `${endpoint.protocol}//${host}`,
      host,
      canonicalUri,
      region: this.region,
      method,
      expiresInSeconds: request.expiresInSeconds,
      now: this.now(),
      credentials: this.credentials,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    });
  }
}

function storageFailure(operation: string, error: unknown): StorageUnavailableError {
  void error;
  // Never surface SDK error bodies: they can contain signed request details.
  return new StorageUnavailableError(`object storage ${operation} failed`);
}
