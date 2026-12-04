import { Redirect } from 'expo-router';
import { useAuth } from '../src/auth/auth-provider.js';
import { LoadingState } from '../src/design-system/index.js';

export default function IndexScreen(): React.JSX.Element {
  const { status, role } = useAuth();

  if (status === 'loading') return <LoadingState label="Starting" />;
  if (status === 'signedIn' && role === 'customer') return <Redirect href="/(customer)/home" />;
  if (status === 'signedIn' && role === 'worker') {
    return <Redirect href="/(worker)/opportunities" />;
  }
  return <Redirect href="/(auth)/sign-in" />;
}
