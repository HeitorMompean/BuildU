import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { AuthProvider } from '../src/auth/auth-provider.js';
import { initSentry } from '../src/sentry.js';

export default function RootLayout(): React.JSX.Element {
  useEffect(() => {
    // No-op until the Sentry package is deliberately added; scrubbing is ready.
    initSentry();
  }, []);

  return (
    <AuthProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </AuthProvider>
  );
}
