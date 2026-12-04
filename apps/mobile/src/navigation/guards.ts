import type { AppRole } from '../auth/cognito.js';

export type SessionStatus = 'loading' | 'signedOut' | 'signedIn' | 'unavailable';
export type AppArea = 'auth' | 'customer' | 'worker' | 'settings' | 'payments';

export interface GuardInput {
  readonly status: SessionStatus;
  readonly role: AppRole | null;
  readonly area: AppArea;
}

const HOME: Record<AppRole, string> = {
  customer: '/(customer)/home',
  worker: '/(worker)/opportunities',
};

/**
 * Pure routing decision: returns the route to redirect to, or `null` when the
 * current area may render. This is a UX boundary only — the API enforces the
 * same role and ownership rules on every request.
 */
export function resolveRedirect(input: GuardInput): string | null {
  const { status, role, area } = input;

  if (status === 'loading') return null;
  if (status === 'unavailable') {
    return area === 'settings' ? null : '/(auth)/sign-in';
  }
  if (status === 'signedOut') {
    return area === 'auth' ? null : '/(auth)/sign-in';
  }
  if (!role) return '/(auth)/sign-in';
  if (area === 'auth') return HOME[role];
  if (area === 'customer') return role === 'customer' ? null : HOME.worker;
  if (area === 'worker') return role === 'worker' ? null : HOME.customer;
  return null;
}

export function canEnter(role: AppRole | null, area: AppArea): boolean {
  if (area === 'settings' || area === 'payments' || area === 'auth') return true;
  return role === area;
}
