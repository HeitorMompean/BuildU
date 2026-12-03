import { useState } from 'react';
import { Redirect, router } from 'expo-router';
import { StyleSheet, TextInput } from 'react-native';
import { useAuth } from '../../src/auth/auth-provider.js';
import { Body, ErrorState, Heading, PrimaryButton, Screen } from '../../src/design-system/index.js';
import { colors, spacing } from '../../src/design-system/index.js';

const MESSAGES: Record<string, string> = {
  AUTH_INVALID_CREDENTIALS: 'That email and password combination is not correct.',
  AUTH_CHALLENGE_REQUIRED: 'This account needs an additional verification step.',
  AUTH_UNAVAILABLE: 'Sign-in is temporarily unavailable. Please try again.',
  AUTH_NOT_CONFIGURED: 'Sign-in is not configured for this build.',
};

export default function SignInScreen(): React.JSX.Element {
  const { status, role, errorCode, signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (status === 'signedIn' && role) {
    return <Redirect href={role === 'worker' ? '/(worker)/opportunities' : '/(customer)/home'} />;
  }

  if (status === 'unavailable' || errorCode === 'AUTH_NOT_CONFIGURED') {
    return (
      <Screen>
        <Heading>Sign in</Heading>
        <ErrorState
          title="Sign-in unavailable"
          message="This build is missing its identity configuration. Contact support."
        />
      </Screen>
    );
  }

  const submit = async (): Promise<void> => {
    if (submitting || email.length === 0 || password.length === 0) return;
    setSubmitting(true);
    await signIn(email, password);
    setSubmitting(false);
  };

  return (
    <Screen>
      <Heading>Sign in</Heading>
      <Body>Use the account you registered with Home Services.</Body>
      <TextInput
        accessibilityLabel="Email address"
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        onChangeText={setEmail}
        placeholder="Email"
        style={styles.input}
        value={email}
      />
      <TextInput
        accessibilityLabel="Password"
        autoComplete="current-password"
        onChangeText={setPassword}
        placeholder="Password"
        secureTextEntry
        style={styles.input}
        value={password}
      />
      {errorCode ? <Body style={styles.error}>{MESSAGES[errorCode] ?? MESSAGES['AUTH_UNAVAILABLE']}</Body> : null}
      <PrimaryButton
        disabled={submitting || email.length === 0 || password.length === 0}
        label={submitting ? 'Signing in…' : 'Sign in'}
        onPress={() => {
          void submit();
        }}
      />
      <PrimaryButton label="Consent and privacy" onPress={() => router.push('/(auth)/consent')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: spacing.md,
    fontSize: 16,
    color: colors.text,
  },
  error: { color: colors.danger },
});
