import { describe, expect, it } from 'vitest';
import { canEnter, resolveRedirect } from '../src/navigation/guards.js';

describe('role-based navigation guards', () => {
  it('sends a signed-out visitor from a customer route to sign-in', () => {
    expect(resolveRedirect({ status: 'signedOut', role: null, area: 'customer' })).toBe(
      '/(auth)/sign-in',
    );
    expect(canEnter(null, 'customer')).toBe(false);
  });

  it('lets a customer stay in the customer area and leaves public routes alone', () => {
    expect(resolveRedirect({ status: 'signedIn', role: 'customer', area: 'customer' })).toBeNull();
    expect(canEnter('customer', 'settings')).toBe(true);
    expect(canEnter('customer', 'payments')).toBe(true);
  });

  it('keeps a worker out of the customer area and vice versa', () => {
    expect(resolveRedirect({ status: 'signedIn', role: 'worker', area: 'customer' })).toBe(
      '/(worker)/opportunities',
    );
    expect(resolveRedirect({ status: 'signedIn', role: 'customer', area: 'worker' })).toBe(
      '/(customer)/home',
    );
  });

  it('redirects a signed-in user away from the auth area', () => {
    expect(resolveRedirect({ status: 'signedIn', role: 'customer', area: 'auth' })).toBe(
      '/(customer)/home',
    );
    expect(resolveRedirect({ status: 'signedIn', role: 'worker', area: 'auth' })).toBe(
      '/(worker)/opportunities',
    );
  });

  it('renders nothing destructive while loading or when identity is unavailable', () => {
    expect(resolveRedirect({ status: 'loading', role: null, area: 'worker' })).toBeNull();
    expect(resolveRedirect({ status: 'unavailable', role: null, area: 'customer' })).toBe(
      '/(auth)/sign-in',
    );
  });

  it('denies a signed-in principal with no role', () => {
    expect(resolveRedirect({ status: 'signedIn', role: null, area: 'customer' })).toBe(
      '/(auth)/sign-in',
    );
  });
});
