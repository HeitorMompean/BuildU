import { createHash } from 'node:crypto';

import {
  type PresignRequest,
  type PresignedRequest,
  type StoragePort,
  type StoredObjectHead,
} from './storage.port.js';

interface StoredObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

/**
 * In-memory object store for tests and local development.
 *
 * It deliberately keeps the same surface as S3 — including signed, expiring
 * URLs — so callers cannot accidentally rely on a public object URL.
 */
export class InMemoryStorage implements StoragePort {
  private readonly objects = new Map<string, StoredObject>();
  private readonly now: () => Date;
  /** Test hook: makes the next write/read fail like an unavailable service. */
  public failing = false;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  async putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    this.assertAvailable();
    this.objects.set(key, { bytes: Uint8Array.from(bytes), contentType });
  }

  async getObject(key: string): Promise<Uint8Array | null> {
    this.assertAvailable();
    return this.objects.get(key)?.bytes ?? null;
  }

  async headObject(key: string): Promise<StoredObjectHead | null> {
    this.assertAvailable();
    const object = this.objects.get(key);
    if (!object) return null;
    return { contentLength: object.bytes.byteLength, contentType: object.contentType };
  }

  async deleteObject(key: string): Promise<void> {
    this.assertAvailable();
    this.objects.delete(key);
  }

  async presignUpload(request: PresignRequest): Promise<PresignedRequest> {
    return this.presign(request);
  }

  async presignDownload(request: PresignRequest): Promise<PresignedRequest> {
    return this.presign(request);
  }

  /** Test helper: inspects what was stored without a signed URL. */
  peek(key: string): StoredObject | undefined {
    return this.objects.get(key);
  }

  private presign(request: PresignRequest): PresignedRequest {
    this.assertAvailable();
    if (!Number.isInteger(request.expiresInSeconds) || request.expiresInSeconds < 1) {
      throw new RangeError('expiresInSeconds must be a positive integer');
    }
    const expiresAt = new Date(this.now().getTime() + request.expiresInSeconds * 1000);
    const headers: Record<string, string> = {};
    const parameters = new URLSearchParams();
    parameters.set('memory-object', request.key);
    parameters.set('expires-at', expiresAt.toISOString());
    if (request.contentType !== undefined) {
      headers['Content-Type'] = request.contentType;
      parameters.set('content-type', request.contentType);
    }
    if (request.contentLength !== undefined) {
      headers['Content-Length'] = String(request.contentLength);
      parameters.set('content-length', String(request.contentLength));
    }
    const signature = createHash('sha256')
      .update(`${request.key}\n${expiresAt.toISOString()}\n${parameters.toString()}`)
      .digest('hex');
    parameters.set('signature', signature);
    return {
      url: `memory://media/${encodeURIComponent(request.key)}?${parameters.toString()}`,
      expiresAt: expiresAt.toISOString(),
      requiredHeaders: headers,
    };
  }

  private assertAvailable(): void {
    if (this.failing) throw new Error('in-memory storage is unavailable');
  }
}
