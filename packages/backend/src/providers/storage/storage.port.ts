/**
 * Provider-neutral object storage port.
 *
 * The media module depends only on this interface, so tests run against an
 * in-memory implementation and production uses S3. Nothing here exposes a
 * public URL: uploads and downloads are always short-lived signed requests.
 */

/** Injection token bound by `MediaModule` to the configured implementation. */
export const STORAGE_PORT = Symbol.for('hs.storage.port');

export interface StoredObjectHead {
  readonly contentLength: number;
  readonly contentType: string | null;
}

export interface PresignRequest {
  readonly key: string;
  /** Always short lived; the implementation rejects values above 900. */
  readonly expiresInSeconds: number;
  /**
   * When supplied, the content type is part of the signature so the client
   * cannot upload a different type than the one that was authorized.
   */
  readonly contentType?: string;
  /** When supplied, the exact byte length is part of the signature. */
  readonly contentLength?: number;
}

export interface PresignedRequest {
  readonly url: string;
  readonly expiresAt: string;
  /** Headers the client must send verbatim for the signature to verify. */
  readonly requiredHeaders: Readonly<Record<string, string>>;
}

export interface StoragePort {
  putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Returns null when the object does not exist. */
  getObject(key: string): Promise<Uint8Array | null>;
  /** Returns null when the object does not exist. */
  headObject(key: string): Promise<StoredObjectHead | null>;
  deleteObject(key: string): Promise<void>;
  presignUpload(request: PresignRequest): Promise<PresignedRequest>;
  presignDownload(request: PresignRequest): Promise<PresignedRequest>;
}

/** Raised when storage is unavailable or misconfigured; never leaks details. */
export class StorageUnavailableError extends Error {
  constructor(message = 'object storage is unavailable') {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}
