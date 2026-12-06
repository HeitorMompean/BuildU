import { describe, expect, it } from 'vitest';

import { requestFingerprint, stableStringify } from './fingerprint.js';

describe('requestFingerprint', () => {
  it('ignores object key order at every level', () => {
    const a = { total: 100, items: [{ sku: 'a', qty: 1 }], note: 'x' };
    const b = { note: 'x', items: [{ qty: 1, sku: 'a' }], total: 100 };
    expect(stableStringify(a)).toBe(stableStringify(b));
    expect(requestFingerprint(a)).toBe(requestFingerprint(b));
  });

  it('keeps array order significant', () => {
    expect(requestFingerprint([1, 2])).not.toBe(requestFingerprint([2, 1]));
  });

  it('changes when any value changes', () => {
    expect(requestFingerprint({ total: 100 })).not.toBe(requestFingerprint({ total: 101 }));
    expect(requestFingerprint({ total: 100 })).not.toBe(requestFingerprint({ total: '100' }));
  });

  it('omits undefined properties like JSON does', () => {
    expect(requestFingerprint({ a: 1, b: undefined })).toBe(requestFingerprint({ a: 1 }));
  });

  it('returns a sha256 hex digest', () => {
    expect(requestFingerprint({ a: 1 })).toMatch(/^[a-f0-9]{64}$/);
  });
});
