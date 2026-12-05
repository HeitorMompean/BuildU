import { describe, expect, it } from 'vitest';

import { InMemoryStorage } from './in-memory-storage.js';
import { S3Storage } from './s3-storage.js';
import { presignS3Url, MAX_PRESIGN_SECONDS } from './sigv4.js';
import {
  StorageUnavailableError,
  type PresignRequest,
} from './storage.port.js';
import { createStorage } from './storage.service.js';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const CREDENTIALS = {
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
};

const UPLOAD: PresignRequest = {
  key: 'quarantine/media-id/token',
  expiresInSeconds: 600,
  contentType: 'image/png',
  contentLength: 1234,
};

describe('presignS3Url', () => {
  const base = {
    origin: 'https://bucket.s3.eu-west-2.amazonaws.com',
    host: 'bucket.s3.eu-west-2.amazonaws.com',
    canonicalUri: '/quarantine/media-id/token',
    region: 'eu-west-2',
    method: 'PUT' as const,
    expiresInSeconds: 600,
    now: NOW,
    credentials: CREDENTIALS,
    headers: { 'Content-Type': 'image/png', 'Content-Length': '1234' },
  };

  it('is deterministic for the same inputs', () => {
    const first = presignS3Url(base);
    const second = presignS3Url(base);
    expect(first.url).toBe(second.url);
    expect(first.expiresAt).toBe('2026-06-01T12:10:00.000Z');
  });

  it('emits the SigV4 query parameters and a 64-hex signature', () => {
    const { url } = presignS3Url(base);
    const parsed = new URL(url);
    expect(parsed.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256');
    expect(parsed.searchParams.get('X-Amz-Date')).toBe('20260601T120000Z');
    expect(parsed.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(parsed.searchParams.get('X-Amz-Credential')).toBe(
      'AKIDEXAMPLE/20260601/eu-west-2/s3/aws4_request',
    );
    expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/);
    expect(parsed.host).toBe(base.host);
    expect(parsed.pathname).toBe(base.canonicalUri);
  });

  it('binds the declared content type and length into the signature', () => {
    const { url, requiredHeaders } = presignS3Url(base);
    const parsed = new URL(url);
    expect(parsed.searchParams.get('X-Amz-SignedHeaders')).toBe(
      'content-length;content-type;host',
    );
    expect(requiredHeaders).toEqual({
      'Content-Type': 'image/png',
      'Content-Length': '1234',
    });

    const changedLength = presignS3Url({ ...base, headers: { ...base.headers, 'Content-Length': '9999' } });
    const changedType = presignS3Url({ ...base, headers: { ...base.headers, 'Content-Type': 'image/jpeg' } });
    expect(changedLength.url).not.toBe(url);
    expect(changedType.url).not.toBe(url);
  });

  it('signs only the host for a plain download URL', () => {
    const { headers: _headers, ...withoutHeaders } = base;
    const { url, requiredHeaders } = presignS3Url({
      ...withoutHeaders,
      method: 'GET',
    });
    const parsed = new URL(url);
    expect(parsed.searchParams.get('X-Amz-SignedHeaders')).toBe('host');
    expect(requiredHeaders).toEqual({});
  });

  it('includes the session token when credentials are temporary', () => {
    const { url } = presignS3Url({
      ...base,
      credentials: { ...CREDENTIALS, sessionToken: 'session-token' },
    });
    expect(new URL(url).searchParams.get('X-Amz-Security-Token')).toBe('session-token');
  });

  it('refuses long-lived URLs', () => {
    expect(() => presignS3Url({ ...base, expiresInSeconds: MAX_PRESIGN_SECONDS + 1 })).toThrow(
      RangeError,
    );
    expect(() => presignS3Url({ ...base, expiresInSeconds: 0 })).toThrow(RangeError);
    expect(() => presignS3Url({ ...base, expiresInSeconds: 10.5 })).toThrow(RangeError);
  });

  it('refuses to sign without credentials', () => {
    expect(() =>
      presignS3Url({ ...base, credentials: { accessKeyId: '', secretAccessKey: '' } }),
    ).toThrow(RangeError);
  });
});

describe('InMemoryStorage', () => {
  it('stores, heads and deletes objects privately', async () => {
    const storage = new InMemoryStorage(() => NOW);
    await storage.putObject('quarantine/a/token', Buffer.from('bytes'), 'image/png');
    const stored = await storage.getObject('quarantine/a/token');
    expect(stored).not.toBeNull();
    expect(Buffer.from(stored!).equals(Buffer.from('bytes'))).toBe(true);
    expect(await storage.headObject('quarantine/a/token')).toEqual({
      contentLength: 5,
      contentType: 'image/png',
    });
    await storage.deleteObject('quarantine/a/token');
    expect(await storage.getObject('quarantine/a/token')).toBeNull();
    expect(await storage.headObject('quarantine/a/token')).toBeNull();
  });

  it('issues expiring signed URLs rather than public links', async () => {
    const storage = new InMemoryStorage(() => NOW);
    const ticket = await storage.presignUpload(UPLOAD);
    const parsed = new URL(ticket.url);
    expect(parsed.protocol).toBe('memory:');
    expect(ticket.expiresAt).toBe('2026-06-01T12:10:00.000Z');
    expect(parsed.searchParams.get('signature')).toMatch(/^[a-f0-9]{64}$/);
    expect(ticket.requiredHeaders).toEqual({
      'Content-Type': 'image/png',
      'Content-Length': '1234',
    });
  });
});

describe('createStorage', () => {
  it('fails closed in production without a bucket', () => {
    expect(() => createStorage({ nodeEnv: 'production' })).toThrow(StorageUnavailableError);
  });

  it('uses the in-memory adapter for local development', () => {
    expect(createStorage({ nodeEnv: 'development' })).toBeInstanceOf(InMemoryStorage);
  });

  it('uses S3 when a bucket is configured', () => {
    expect(
      createStorage({ bucket: 'media-bucket', region: 'eu-west-2', nodeEnv: 'production' }),
    ).toBeInstanceOf(S3Storage);
  });
});

describe('S3Storage presigning', () => {
  const storage = new S3Storage({
    bucket: 'media-bucket',
    region: 'eu-west-2',
    credentials: CREDENTIALS,
    now: () => NOW,
  });

  it('presigns a constrained virtual-hosted upload', async () => {
    const ticket = await storage.presignUpload(UPLOAD);
    const parsed = new URL(ticket.url);
    expect(parsed.host).toBe('media-bucket.s3.eu-west-2.amazonaws.com');
    expect(parsed.pathname).toBe('/quarantine/media-id/token');
    expect(parsed.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(parsed.searchParams.get('X-Amz-SignedHeaders')).toBe(
      'content-length;content-type;host',
    );
    expect(ticket.url).not.toContain(CREDENTIALS.secretAccessKey);
  });

  it('presigns a short-lived download with only the host signed', async () => {
    const ticket = await storage.presignDownload({ key: 'quarantine/a/b', expiresInSeconds: 300 });
    const parsed = new URL(ticket.url);
    expect(parsed.searchParams.get('X-Amz-SignedHeaders')).toBe('host');
    expect(ticket.expiresAt).toBe('2026-06-01T12:05:00.000Z');
  });

  it('uses path-style addressing when configured', async () => {
    const pathStyle = new S3Storage({
      bucket: 'media-bucket',
      region: 'eu-west-2',
      endpoint: 'http://localhost:9000',
      forcePathStyle: true,
      credentials: CREDENTIALS,
      now: () => NOW,
    });
    const ticket = await pathStyle.presignDownload({ key: 'a/b', expiresInSeconds: 60 });
    const parsed = new URL(ticket.url);
    expect(parsed.host).toBe('localhost:9000');
    expect(parsed.pathname).toBe('/media-bucket/a/b');
  });

  it('refuses to presign without explicit credentials', async () => {
    const anonymous = new S3Storage({ bucket: 'media-bucket', region: 'eu-west-2' });
    await expect(anonymous.presignUpload(UPLOAD)).rejects.toBeInstanceOf(
      StorageUnavailableError,
    );
  });
});
