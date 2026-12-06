import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { AesGcmTokenCipher, hashDeviceToken, UnconfiguredTokenCipher } from './device-token.js';

const TOKEN = 'ExponentPushToken[abcdefghijklmnopqrstuv]';

describe('device tokens', () => {
  it('hashes deterministically without exposing the token', () => {
    const first = hashDeviceToken(TOKEN);
    const second = hashDeviceToken(TOKEN);
    expect(first.equals(second)).toBe(true);
    expect(first.length).toBe(32);
    expect(first.toString('utf8')).not.toContain('ExponentPushToken');
  });

  it('round-trips a token through AES-256-GCM', () => {
    const cipher = new AesGcmTokenCipher(randomBytes(32));
    const encrypted = cipher.encrypt(TOKEN);
    expect(encrypted.toString('utf8')).not.toContain('ExponentPushToken');
    expect(cipher.decrypt(encrypted)).toBe(TOKEN);
  });

  it('uses a fresh iv so the same token encrypts differently', () => {
    const cipher = new AesGcmTokenCipher(randomBytes(32));
    expect(cipher.encrypt(TOKEN).equals(cipher.encrypt(TOKEN))).toBe(false);
  });

  it('fails to decrypt under a different key without leaking either value', () => {
    const encrypted = new AesGcmTokenCipher(randomBytes(32)).encrypt(TOKEN);
    const other = new AesGcmTokenCipher(randomBytes(32));
    expect(() => other.decrypt(encrypted)).toThrow(/could not be decrypted/);
    try {
      other.decrypt(encrypted);
    } catch (error) {
      expect((error as Error).message).not.toContain('ExponentPushToken');
      expect((error as Error).message).not.toContain(encrypted.toString('base64'));
    }
  });

  it('fails closed when the key is missing', () => {
    const cipher = new UnconfiguredTokenCipher();
    expect(() => cipher.encrypt()).toThrow(/NOTIFICATION_TOKEN_KEY/);
    expect(() => cipher.decrypt()).toThrow(/NOTIFICATION_TOKEN_KEY/);
  });

  it('builds from a base64 environment key only when it is 32 bytes', () => {
    const key = randomBytes(32).toString('base64');
    const cipher = AesGcmTokenCipher.fromBase64(key);
    expect(cipher.decrypt(cipher.encrypt(TOKEN))).toBe(TOKEN);
    expect(() => AesGcmTokenCipher.fromBase64(randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
  });
});
