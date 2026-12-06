import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { AppError } from '../../common/errors/app-error.js';

/**
 * Push tokens are bearer credentials: anyone holding one can push to the
 * device. Migration `0011` therefore stores a hash for lookup and a
 * ciphertext for sending, never the raw token.
 */
export interface TokenCipher {
  encrypt(token: string): Buffer;
  decrypt(payload: Buffer): string;
}

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
export const DEVICE_TOKEN_ENV = 'NOTIFICATION_TOKEN_KEY';

export function hashDeviceToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/**
 * AES-256-GCM envelope used until a KMS-backed cipher is wired. The key is
 * supplied through the deployment secret store, never a file or the repo.
 */
export class AesGcmTokenCipher implements TokenCipher {
  constructor(private readonly key: Buffer) {
    if (key.length !== 32) {
      throw new AppError('NOTIFICATION_TOKEN_KEY_INVALID', 'token key must be 32 bytes', 500);
    }
  }

  static fromBase64(encoded: string): AesGcmTokenCipher {
    let key: Buffer;
    try {
      key = Buffer.from(encoded, 'base64');
    } catch {
      throw new AppError('NOTIFICATION_TOKEN_KEY_INVALID', 'token key is not valid base64', 500);
    }
    if (key.length !== 32) {
      throw new AppError('NOTIFICATION_TOKEN_KEY_INVALID', 'token key must be 32 bytes', 500);
    }
    return new AesGcmTokenCipher(key);
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): TokenCipher {
    const encoded = env[DEVICE_TOKEN_ENV];
    return encoded ? AesGcmTokenCipher.fromBase64(encoded) : new UnconfiguredTokenCipher();
  }

  encrypt(token: string): Buffer {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
  }

  decrypt(payload: Buffer): string {
    if (payload.length <= IV_BYTES + TAG_BYTES) {
      throw new AppError('DEVICE_TOKEN_UNREADABLE', 'stored token is malformed', 500);
    }
    const iv = payload.subarray(0, IV_BYTES);
    const tag = payload.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
    const ciphertext = payload.subarray(IV_BYTES + TAG_BYTES);
    try {
      const decipher = createDecipheriv(ALGORITHM, this.key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    } catch {
      // Never echo the ciphertext or the key: an auth-tag failure is enough.
      throw new AppError('DEVICE_TOKEN_UNREADABLE', 'stored token could not be decrypted', 500);
    }
  }
}

/** Fails closed: without a key, registration and sending are unavailable. */
export class UnconfiguredTokenCipher implements TokenCipher {
  encrypt(): Buffer {
    throw new AppError(
      'NOTIFICATION_TOKEN_KEY_MISSING',
      `${DEVICE_TOKEN_ENV} is not configured; device registration is unavailable`,
      503,
    );
  }

  decrypt(): string {
    throw new AppError(
      'NOTIFICATION_TOKEN_KEY_MISSING',
      `${DEVICE_TOKEN_ENV} is not configured; push delivery is unavailable`,
      503,
    );
  }
}

export const TOKEN_CIPHER = Symbol.for('hs.notifications.tokenCipher');
