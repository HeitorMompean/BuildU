import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  AuthError,
  CognitoAuthClient,
  decodeJwtPayload,
  roleFromClaims,
  type AppRole,
} from './cognito.js';
import { tokenStore } from './storage.js';
import { env, hasCognitoConfig } from '../config/env.js';
import type { SessionStatus } from '../navigation/guards.js';

export interface Session {
  readonly status: SessionStatus;
  readonly role: AppRole | null;
  readonly errorCode: string | null;
}

export interface AuthContextValue extends Session {
  signIn(email: string, password: string): Promise<void>;
  signOut(): void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const configured = hasCognitoConfig(env);
  const client = useMemo(
    () =>
      configured
        ? new CognitoAuthClient({
            region: env.cognitoRegion as string,
            clientId: env.cognitoClientId as string,
          })
        : null,
    [configured],
  );

  const [session, setSession] = useState<Session>(() => ({
    status: configured ? 'signedOut' : 'unavailable',
    role: null,
    errorCode: configured ? null : 'AUTH_NOT_CONFIGURED',
  }));

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!client) {
        setSession({ status: 'unavailable', role: null, errorCode: 'AUTH_NOT_CONFIGURED' });
        return;
      }
      try {
        const tokens = await client.signIn(email, password);
        tokenStore.write(tokens);
        const claims = decodeJwtPayload(tokens.idToken);
        setSession({ status: 'signedIn', role: roleFromClaims(claims), errorCode: null });
      } catch (error) {
        const code = error instanceof AuthError ? error.code : 'AUTH_UNAVAILABLE';
        // Only the stable code escapes; credentials never reach state or logs.
        setSession({ status: 'signedOut', role: null, errorCode: code });
      }
    },
    [client],
  );

  const signOut = useCallback(() => {
    tokenStore.clear();
    setSession({ status: 'signedOut', role: null, errorCode: null });
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ ...session, signIn, signOut }),
    [session, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
