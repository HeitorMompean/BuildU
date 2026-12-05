import { router } from 'expo-router';
import { Body, Card, Heading, Notice, PrimaryButton, Screen } from '../../src/design-system/index.js';
import { useAuth } from '../../src/auth/auth-provider.js';

export default function CustomerHomeScreen(): React.JSX.Element {
  const { role } = useAuth();
  return (
    <Screen>
      <Heading>Your home services</Heading>
      <Body>Signed in as {role ?? 'customer'}.</Body>
      <PrimaryButton
        label="Post a job"
        onPress={() => router.push('/(customer)/jobs/new/service')}
      />
      <PrimaryButton label="View my jobs" onPress={() => router.push('/(customer)/jobs')} />
      <Card>
        <Heading>How it works</Heading>
        <Body>Choose a service, describe the job, and pick a time.</Body>
        <Body>Workers send quotes; you choose one. Nothing is charged when you post.</Body>
      </Card>
      <Notice>Exact addresses are only shared with the worker you book.</Notice>
    </Screen>
  );
}
