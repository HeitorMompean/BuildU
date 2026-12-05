import { Tabs } from 'expo-router';
import { RoleGate } from '../../src/navigation/RoleGate.js';

export default function WorkerLayout(): React.JSX.Element {
  return (
    <RoleGate area="worker">
      <Tabs screenOptions={{ headerShown: true }}>
        <Tabs.Screen name="opportunities" options={{ title: 'Opportunities' }} />
        <Tabs.Screen name="bookings" options={{ title: 'Bookings' }} />
        <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
      </Tabs>
    </RoleGate>
  );
}
