import { Body, Heading, PrimaryButton, Screen } from '../../src/design-system/index.js';
import { useAuth } from '../../src/auth/auth-provider.js';
import { TOKEN_PERSISTENCE } from '../../src/auth/storage.js';

export default function AccountScreen(): React.JSX.Element {
  const { role, signOut } = useAuth();
  return (
    <Screen>
      <Heading>Account</Heading>
      <Body>Role: {role ?? 'signed out'}</Body>
      <Body>Session tokens are kept in memory only ({TOKEN_PERSISTENCE}).</Body>
      <PrimaryButton label="Sign out" onPress={signOut} />
    </Screen>
  );
}
