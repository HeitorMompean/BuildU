import { router } from 'expo-router';
import { Body, Card, EmptyState, Heading, PrimaryButton, Screen } from '../../src/design-system/index.js';
import { useAuth } from '../../src/auth/auth-provider.js';

// Synthetic fixture only: no job or matching behavior is implemented here.
const UPCOMING: ReadonlyArray<{ id: string; title: string; when: string }> = [
  { id: 'synthetic-1', title: 'Synthetic fixture: kitchen tap repair', when: 'Tomorrow, 09:00' },
  { id: 'synthetic-2', title: 'Synthetic fixture: garden clearance', when: 'Friday, 14:00' },
];

export default function CustomerHomeScreen(): React.JSX.Element {
  const { role } = useAuth();
  return (
    <Screen>
      <Heading>Your home services</Heading>
      <Body>Signed in as {role ?? 'customer'}.</Body>
      <PrimaryButton label="Post a job" onPress={() => router.push('/(customer)/jobs/new/service')} />
      <Heading>Upcoming</Heading>
      {UPCOMING.length === 0 ? (
        <EmptyState title="Nothing booked" message="Bookings will appear here once you accept a quote." />
      ) : (
        UPCOMING.map((item) => (
          <Card key={item.id} accessible accessibilityLabel={`${item.title}, ${item.when}`}>
            <Body>{item.title}</Body>
            <Body>{item.when}</Body>
          </Card>
        ))
      )}
    </Screen>
  );
}
