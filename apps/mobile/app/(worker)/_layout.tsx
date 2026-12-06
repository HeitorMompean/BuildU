import { Stack } from 'expo-router';

/**
 * Worker route group. Screens are registered here only; the root stack and
 * customer routes stay untouched.
 */
export default function WorkerLayout(): React.JSX.Element {
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerBackTitle: 'Back',
      }}
    >
      <Stack.Screen name="profile" options={{ title: 'Worker profile' }} />
      <Stack.Screen name="opportunities" options={{ title: 'Opportunities' }} />
      <Stack.Screen name="opportunities/[id]" options={{ title: 'Opportunity' }} />
      <Stack.Screen name="quotes/new/[jobId]" options={{ title: 'New quote' }} />
      <Stack.Screen name="quotes/[id]" options={{ title: 'Quote' }} />
      <Stack.Screen name="bookings" options={{ title: 'Bookings' }} />
      <Stack.Screen name="bookings/[id]" options={{ title: 'Booking' }} />
    </Stack>
  );
}
