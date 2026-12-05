import { Injectable } from '@nestjs/common';

import { InMemoryStorage } from './in-memory-storage.js';
import { S3Storage } from './s3-storage.js';
import {
  type PresignRequest,
  type PresignedRequest,
  type StoragePort,
  StorageUnavailableError,
  type StoredObjectHead,
} from './storage.port.js';

export interface StorageEnvironment {
  readonly bucket?: string;
  readonly region?: string;
  readonly endpoint?: string;
  readonly forcePathStyle?: boolean;
  readonly accessKeyId?: string;
  readonly secretAccessKey?: string;
  readonly sessionToken?: string;
  readonly nodeEnv?: string;
}

/**
 * Builds the configured storage adapter.
 *
 * Production fails closed: without a bucket this throws instead of silently
 * keeping media in process memory. Local development and tests fall back to
 * the in-memory adapter so no AWS call is ever made implicitly.
 */
export function createStorage(environment: StorageEnvironment): StoragePort {
  const bucket = environment.bucket;
  if (bucket === undefined || bucket === '') {
    if (environment.nodeEnv === 'production') {
      throw new StorageUnavailableError('MEDIA_BUCKET must be configured in production');
    }
    return new InMemoryStorage();
  }

  const credentials =
    environment.accessKeyId !== undefined && environment.secretAccessKey !== undefined
      ? {
          accessKeyId: environment.accessKeyId,
          secretAccessKey: environment.secretAccessKey,
          ...(environment.sessionToken !== undefined
            ? { sessionToken: environment.sessionToken }
            : {}),
        }
      : undefined;

  return new S3Storage({
    bucket,
    region: environment.region ?? 'eu-west-2',
    ...(environment.endpoint !== undefined ? { endpoint: environment.endpoint } : {}),
    ...(environment.forcePathStyle !== undefined
      ? { forcePathStyle: environment.forcePathStyle }
      : {}),
    ...(credentials !== undefined ? { credentials } : {}),
  });
}

function environmentFromProcess(): StorageEnvironment {
  return {
    ...(process.env.MEDIA_BUCKET !== undefined ? { bucket: process.env.MEDIA_BUCKET } : {}),
    ...(process.env.AWS_REGION !== undefined ? { region: process.env.AWS_REGION } : {}),
    ...(process.env.S3_ENDPOINT !== undefined ? { endpoint: process.env.S3_ENDPOINT } : {}),
    ...(process.env.S3_FORCE_PATH_STYLE === 'true' ? { forcePathStyle: true } : {}),
    ...(process.env.AWS_ACCESS_KEY_ID !== undefined
      ? { accessKeyId: process.env.AWS_ACCESS_KEY_ID }
      : {}),
    ...(process.env.AWS_SECRET_ACCESS_KEY !== undefined
      ? { secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY }
      : {}),
    ...(process.env.AWS_SESSION_TOKEN !== undefined
      ? { sessionToken: process.env.AWS_SESSION_TOKEN }
      : {}),
    ...(process.env.NODE_ENV !== undefined ? { nodeEnv: process.env.NODE_ENV } : {}),
  };
}

/**
 * Nest provider bound to `STORAGE_PORT` by the media module.
 *
 * The adapter is created on first use, so importing the module never touches
 * credentials or the network.
 */
@Injectable()
export class StorageService implements StoragePort {
  private delegate: StoragePort | undefined;

  private get storage(): StoragePort {
    this.delegate ??= createStorage(environmentFromProcess());
    return this.delegate;
  }

  putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    return this.storage.putObject(key, bytes, contentType);
  }

  getObject(key: string): Promise<Uint8Array | null> {
    return this.storage.getObject(key);
  }

  headObject(key: string): Promise<StoredObjectHead | null> {
    return this.storage.headObject(key);
  }

  deleteObject(key: string): Promise<void> {
    return this.storage.deleteObject(key);
  }

  presignUpload(request: PresignRequest): Promise<PresignedRequest> {
    return this.storage.presignUpload(request);
  }

  presignDownload(request: PresignRequest): Promise<PresignedRequest> {
    return this.storage.presignDownload(request);
  }
}
