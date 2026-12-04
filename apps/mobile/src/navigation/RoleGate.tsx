import { useEffect, type ReactNode } from 'react';
import { router } from 'expo-router';
import { useAuth } from '../auth/auth-provider.js';
import { resolveRedirect, type AppArea } from './guards.js';
import { LoadingState } from '../design-system/index.js';

/**
 * Enforces the pure guard for a route group. The API re-checks role and
 * ownership on every request; this only keeps the UI in the right area.
 */
export function RoleGate({
  area,
  children,
}: {
  area: AppArea;
  children: ReactNode;
}): React.JSX.Element {
  const { status, role } = useAuth();
  const target = resolveRedirect({ status, role, area });

  useEffect(() => {
    if (target) router.replace(target);
  }, [target]);

  if (target || status === 'loading') return <LoadingState />;
  return <>{children}</>;
}
