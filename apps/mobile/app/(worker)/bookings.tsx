import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { createBookingApi, scheduleLabel, statusLabel, type Booking } from '../../src/features/bookings/index.js';
import { formatMoney } from '../../src/features/quotes/index.js';
import { useWorkerHttp } from '../../src/features/workers/hooks.js';

export default function WorkerBookingsScreen(): React.JSX.Element {
  const router = useRouter();
  const { http, signedIn } = useWorkerHttp();
  const api = createBookingApi(http);
  const [items, setItems] = useState<readonly Booking[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    async (cursor?: string) => {
      setLoading(true);
      setError(null);
      try {
        const page = await api.list({ limit: 20, ...(cursor ? { cursor } : {}) });
        setItems((current) => (cursor ? [...current, ...page.items] : page.items));
        setNextCursor(page.nextCursor ?? null);
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'Could not load bookings.');
      } finally {
        setLoading(false);
      }
    },
    [http],
  );

  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  if (!signedIn) return <View style={styles.centered}><Text>Sign in to see your bookings.</Text></View>;

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      refreshControl={<RefreshControl refreshing={loading && items.length === 0} onRefresh={() => void load()} />}
      ListEmptyComponent={loading ? <ActivityIndicator /> : <Text style={styles.muted}>No assigned bookings yet.</Text>}
      ListFooterComponent={
        error ? (
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        ) : nextCursor ? (
          <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => void load(nextCursor)}>
            <Text>Load more</Text>
          </Pressable>
        ) : null
      }
      contentContainerStyle={styles.list}
      renderItem={({ item }) => (
        <Pressable accessibilityRole="button" style={styles.card} onPress={() => router.push(`/bookings/${item.id}`)}>
          <Text style={styles.title}>{statusLabel(item.status)}</Text>
          <Text style={styles.muted}>{scheduleLabel(item)}</Text>
          <Text style={styles.muted}>{formatMoney(item.total)}</Text>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 12 },
  card: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 12, padding: 16, gap: 6 },
  title: { fontSize: 17, fontWeight: '600' },
  muted: { color: '#475467' },
  error: { color: '#b42318', marginTop: 12 },
  secondary: { alignItems: 'center', padding: 12, borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 12 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
