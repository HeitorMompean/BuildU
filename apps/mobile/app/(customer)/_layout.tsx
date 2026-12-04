import { Tabs } from 'expo-router';
import { RoleGate } from '../../src/navigation/RoleGate.js';

export default function CustomerLayout(): React.JSX.Element {
  return (
    <RoleGate area="customer">
      <Tabs screenOptions={{ headerShown: true }}>
        <Tabs.Screen name="home" options={{ title: 'Home' }} />
        <Tabs.Screen name="jobs" options={{ title: 'Jobs' }} />
        <Tabs.Screen name="bookings" options={{ title: 'Bookings' }} />
      </Tabs>
    </RoleGate>
  );
}
