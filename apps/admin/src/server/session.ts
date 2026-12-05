import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { unsealSession, type AdminSession } from './auth';
import { adminConfig, issuerFor, requireIdentityConfig } from './config';
import { requirePermission, type AdminPermission } from './permissions';

export const SESSION_COOKIE = 'hs_admin_session';

export async function getSession(): Promise<AdminSession | null> {
  if (!adminConfig.sessionSecret) return null;
  const store = await cookies();
  const value = store.get(SESSION_COOKIE)?.value;
  if (!value) return null;
  return unsealSession(value, adminConfig.sessionSecret);
}

export async function requireSession(): Promise<AdminSession> {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  return session;
}

export async function requireAdminPermission(permission: AdminPermission): Promise<AdminSession> {
  const session = await requireSession();
  const config = requireIdentityConfig();
  requirePermission(session, permission, issuerFor(config));
  return session;
}
