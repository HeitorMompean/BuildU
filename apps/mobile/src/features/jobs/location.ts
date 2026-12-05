import type { JobLocationInputDto } from './types.js';

/**
 * Foreground-only location.
 *
 * Nothing in this module can request background access: the native seam only
 * exposes `requestPermission` and `getCurrent`, which the platform maps to a
 * one-off foreground read after an explicit tap. `expo-location` is not a
 * dependency yet (ROOT lease), so the native provider reports `unavailable`
 * until it is added; manual address/pin entry always works.
 */
export const LOCATION_SCOPE = 'foreground-after-user-action' as const;

export type PermissionState = 'granted' | 'denied' | 'unavailable' | 'undetermined';

export interface ForegroundCoordinates {
  readonly latitude: number;
  readonly longitude: number;
}

export interface NativeForegroundLocation {
  requestPermission(): Promise<PermissionState>;
  getCurrent(): Promise<ForegroundCoordinates | null>;
}

export function createNativeLocationProvider(
  native?: NativeForegroundLocation | null,
): NativeForegroundLocation {
  return (
    native ?? {
      requestPermission: async () => 'unavailable',
      getCurrent: async () => null,
    }
  );
}

export interface ManualLocationInput {
  readonly addressLine1: string;
  readonly addressLine2?: string;
  readonly city: string;
  readonly postcode: string;
  readonly latitude: string;
  readonly longitude: string;
}

export type ManualLocationResult =
  | { readonly ok: true; readonly location: JobLocationInputDto }
  | { readonly ok: false; readonly errors: Readonly<Record<string, string>> };

const MAX = { line: 200, city: 120, postcode: 16 } as const;

function parseCoordinate(value: string, limit: number): number | null {
  const trimmed = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || Math.abs(parsed) > limit) return null;
  return parsed;
}

/** Validates what the customer typed or pinned; never invents coordinates. */
export function validateManualLocation(input: ManualLocationInput): ManualLocationResult {
  const errors: Record<string, string> = {};
  const line1 = input.addressLine1.trim();
  if (line1.length === 0 || line1.length > MAX.line) {
    errors['addressLine1'] = 'Enter the first line of the address.';
  }
  const line2 = (input.addressLine2 ?? '').trim();
  if (line2.length > MAX.line) errors['addressLine2'] = 'Keep the second line shorter.';
  const city = input.city.trim();
  if (city.length === 0 || city.length > MAX.city) errors['city'] = 'Enter the town or city.';
  const postcode = input.postcode.trim();
  if (postcode.length < 3 || postcode.length > MAX.postcode) errors['postcode'] = 'Enter the postcode.';
  const latitude = parseCoordinate(input.latitude, 90);
  if (latitude === null) errors['latitude'] = 'Latitude must be between -90 and 90.';
  const longitude = parseCoordinate(input.longitude, 180);
  if (longitude === null) errors['longitude'] = 'Longitude must be between -180 and 180.';

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    location: {
      addressLine1: line1,
      ...(line2.length > 0 ? { addressLine2: line2 } : {}),
      city,
      postcode,
      latitude: latitude as number,
      longitude: longitude as number,
    },
  };
}

/** Permission copy for the location step; `null` means nothing to say. */
export function permissionNotice(state: PermissionState): string | null {
  if (state === 'denied') {
    return 'Location permission was denied. Enter the address and pin the spot on the map yourself.';
  }
  if (state === 'unavailable') {
    return 'Automatic location is not available in this build. Enter the address and pin the spot yourself.';
  }
  return null;
}

/**
 * The customer must tap a button before any read; this documents the only
 * allowed trigger and keeps the ordering testable.
 */
export const LOCATION_REQUIRES_USER_ACTION = true;
