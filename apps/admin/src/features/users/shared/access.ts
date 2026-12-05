// R05-C: permission gates shared by the users, workers, and jobs pages.
//
// `requireAdminPermission` is the single authorization helper from R04-C and
// stays authoritative: it redirects a signed-out visitor and throws
// `PermissionError` for a signed-in admin without the permission. These
// wrappers only convert that throw into a renderable "denied" state so a
// missing permission is a 403-style page rather than a 500; they never grant
// anything themselves.
import type { AdminSession } from '../../../server/auth';
import { requireIdentityConfig, issuerFor } from '../../../server/config';
import { PermissionError, hasPermission, type AdminPermission } from '../../../server/permissions';
import { requireAdminPermission } from '../../../server/session';

export type PageAccess =
  | { readonly ok: true; readonly session: AdminSession }
  | { readonly ok: false; readonly permission: AdminPermission };

export async function pageAccess(permission: AdminPermission): Promise<PageAccess> {
  try {
    return { ok: true, session: await requireAdminPermission(permission) };
  } catch (error) {
    if (error instanceof PermissionError) return { ok: false, permission };
    throw error;
  }
}

/**
 * Whether the current session may use a mutation. This only decides whether a
 * form is shown: the server action repeats `pageAccess` for `permission`
 * before it calls the API, so a hidden form is never the authorization.
 */
export function sessionCan(session: AdminSession, permission: AdminPermission): boolean {
  try {
    return hasPermission(session, permission, issuerFor(requireIdentityConfig()));
  } catch {
    return false;
  }
}
