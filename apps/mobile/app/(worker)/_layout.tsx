import { Stack } from 'expo-router';

/**
 * Worker route stack. Tab registration is deliberately left to the shared
 * navigation owner; this layout only gives the worker screens a header and a
 * stable back stack.
 */
export default function WorkerLayout(): React.JSX.Element {
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerTitleAlign: 'center',
      }}
    >
      <Stack.Screen name="opportunities" options={{ title: 'Opportunities' }} />
      <Stack.Screen name="opportunities/[id]" options={{ title: 'Opportunity' }} />
      <Stack.Screen name="quotes/new/[jobId]" options={{ title: 'New quote' }} />
      <Stack.Screen name="quotes/[id]" options={{ title: 'Quote' }} />
      <Stack.Screen name="bookings" options={{ title: 'My bookings' }} />
      <Stack.Screen name="bookings/[id]" options={{ title: 'Booking' }} />
      <Stack.Screen name="profile" options={{ title: 'Worker profile' }} />
    </Stack>
  );
}
