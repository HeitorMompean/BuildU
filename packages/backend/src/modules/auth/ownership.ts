// R03-C: ownership checks services can reuse. A UUID is never authorization:
// the caller must match the resource owner, or be an admin with the explicit
// permission the caller names. Denials are uniform to avoid enumeration.
import { AuthException } from './auth.errors.js';
import type { AuthenticatedPrincipal } from './principal.js';
import { hasPermission } from './principal.js';

export interface OwnershipOptions {
  /** Admin permission that may bypass ownership, e.g. `jobs:read`. */
  readonly adminPermission?: string;
}

export function assertOwnership(
  principal: AuthenticatedPrincipal,
  ownerUserId: string,
  options: OwnershipOptions = {},
): void {
  if (principal.userId === ownerUserId) return;
  if (options.adminPermission && hasPermission(principal, options.adminPermission)) return;
  throw new AuthException('AUTH_OWNERSHIP_REQUIRED', 'You do not have access to this resource');
}

export function isOwner(principal: AuthenticatedPrincipal, ownerUserId: string): boolean {
  return principal.userId === ownerUserId;
}
