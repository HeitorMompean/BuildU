import { describe, expect, it } from 'vitest';
import {
  createNativeLocationProvider,
  LOCATION_REQUIRES_USER_ACTION,
  LOCATION_SCOPE,
  permissionNotice,
  validateManualLocation,
} from './location.js';

describe('foreground location provider', () => {
  it('reports unavailable instead of inventing coordinates when no module exists', async () => {
    const provider = createNativeLocationProvider(null);
    await expect(provider.requestPermission()).resolves.toBe('unavailable');
    await expect(provider.getCurrent()).resolves.toBeNull();
  });

  it('only ever exposes one-off foreground reads', () => {
    expect(LOCATION_SCOPE).toBe('foreground-after-user-action');
    expect(LOCATION_REQUIRES_USER_ACTION).toBe(true);
  });

  it('explains a denied permission and points at manual entry', () => {
    expect(permissionNotice('denied')).toContain('denied');
    expect(permissionNotice('denied')).toContain('Enter the address');
    expect(permissionNotice('unavailable')).toContain('not available');
    expect(permissionNotice('undetermined')).toBeNull();
    expect(permissionNotice('granted')).toBeNull();
  });
});

describe('validateManualLocation', () => {
  const valid = {
    addressLine1: '1 Test Street',
    city: 'London',
    postcode: 'E1 6AN',
    latitude: '51.5',
    longitude: '-0.12',
  };

  it('accepts a complete manual address', () => {
    const result = validateManualLocation(valid);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.location).toEqual({
      addressLine1: '1 Test Street',
      city: 'London',
      postcode: 'E1 6AN',
      latitude: 51.5,
      longitude: -0.12,
    });
    expect(result.location.addressLine2).toBeUndefined();
  });

  it('keeps an optional second line when provided', () => {
    const result = validateManualLocation({ ...valid, addressLine2: 'Flat 2' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.location.addressLine2).toBe('Flat 2');
  });

  it('rejects missing fields and out-of-range coordinates', () => {
    const result = validateManualLocation({
      addressLine1: ' ',
      city: '',
      postcode: 'E',
      latitude: '91',
      longitude: 'junk',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual([
      'addressLine1',
      'city',
      'latitude',
      'longitude',
      'postcode',
    ]);
  });
});
