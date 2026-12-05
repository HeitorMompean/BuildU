import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { createOpportunityApi, expiryLabel, type Opportunity } from '../../src/features/matching/index.js';
import { formatMoney } from '../../src/features/quotes/index.js';
import { useWorkerHttp } from '../../src/features/workers/hooks.js';

export default function OpportunitiesScreen(): React.JSX.Element {
  const router = useRouter();
  const { http, signedIn } = useWorkerHttp();
  const api = createOpportunityApi(http);
  const [items, setItems] = useState<readonly Opportunity[]>([]);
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
        setNextCursor(page.nextCursor);
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'Could not load opportunities.');
      } finally {
        setLoading(false);
      }
    },
    [http],
  );

  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  if (!signedIn) {
    return (
      <View style={styles.centered}>
        <Text style={styles.muted}>Sign in as a worker to see opportunities.</Text>
      </View>
    );
  }

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      refreshControl={<RefreshControl refreshing={loading && items.length === 0} onRefresh={() => void load()} />}
      ListEmptyComponent={
        loading ? <ActivityIndicator /> : <Text style={styles.muted}>No opportunities right now.</Text>
      }
      ListFooterComponent={
        error ? (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : nextCursor ? (
          <Pressable
            accessibilityRole="button"
            style={styles.secondary}
            onPress={() => void load(nextCursor)}
          >
            <Text>Load more</Text>
          </Pressable>
        ) : null
      }
      renderItem={({ item }) => {
        const expired = new Date(item.expiresAt).getTime() <= Date.now();
        return (
          <Pressable
            accessibilityRole="button"
            style={styles.card}
            onPress={() => router.push(`/opportunities/${item.id}`)}
          >
            <Text style={styles.title}>{item.job.title}</Text>
            <Text style={styles.muted}>{expiryLabel(item, new Date())}</Text>
            <Text style={styles.muted}>
              {item.job.budget ? `Budget ${formatMoney(item.job.budget)}` : 'Budget open'} ·{' '}
              {(Math.round(item.job.distanceMeters / 100) / 10).toFixed(1)} km
            </Text>
            <Text style={[styles.badge, expired && styles.badgeExpired]}>{expired ? 'expired' : item.status}</Text>
          </Pressable>
        );
      }}
      contentContainerStyle={styles.list}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 12 },
  card: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 12, padding: 16, gap: 6 },
  title: { fontSize: 17, fontWeight: '600' },
  muted: { color: '#475467' },
  error: { color: '#b42318', marginTop: 12 },
  badge: { alignSelf: 'flex-start', color: '#175cd3', fontWeight: '600' },
  badgeExpired: { color: '#b42318' },
  secondary: { alignItems: 'center', padding: 12, borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 12 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
