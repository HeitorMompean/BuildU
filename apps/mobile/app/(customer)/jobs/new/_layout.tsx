import { Stack } from 'expo-router';
import { JobDraftProvider } from '../../../../src/features/jobs/draft-context.js';
import { RoleGate } from '../../../../src/navigation/RoleGate.js';

/** The draft lives above the steps, so back/forward never loses input. */
export default function NewJobLayout(): React.JSX.Element {
  return (
    <RoleGate area="customer">
      <JobDraftProvider>
        <Stack screenOptions={{ headerShown: true }}>
          <Stack.Screen name="service" options={{ title: 'Choose a service' }} />
          <Stack.Screen name="details" options={{ title: 'Describe the job' }} />
          <Stack.Screen name="schedule" options={{ title: 'Pick a time' }} />
          <Stack.Screen name="location" options={{ title: 'Where is the job?' }} />
          <Stack.Screen name="review" options={{ title: 'Review and post' }} />
        </Stack>
      </JobDraftProvider>
    </RoleGate>
  );
}
