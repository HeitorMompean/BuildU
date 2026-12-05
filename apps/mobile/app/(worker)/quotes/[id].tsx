import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  createQuoteApi,
  expiryLabel,
  formatMoney,
  statusLabel,
  type Quote,
} from '../../../src/features/quotes/index.js';
import { useWorkerHttp } from '../../../src/features/workers/hooks.js';

export default function QuoteDetailScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { http, signedIn } = useWorkerHttp();
  const api = createQuoteApi(http);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setQuote(await api.get(id));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load this quote.');
    }
  }, [id, http]);

  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  if (!signedIn) return <View style={styles.centered}><Text>Sign in to view this quote.</Text></View>;
  if (!quote) {
    return (
      <View style={styles.centered}>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : <ActivityIndicator />}
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>{statusLabel(quote.status)}</Text>
      <Text style={styles.muted}>{expiryLabel(quote, new Date())}</Text>
      <Text style={styles.total}>{formatMoney(quote.total)}</Text>

      {quote.message ? <Text style={styles.muted}>{quote.message}</Text> : null}

      {quote.lineItems.map((item) => (
        <View key={item.id} style={styles.row}>
          <View style={styles.grow}>
            <Text style={styles.label}>{item.description}</Text>
            <Text style={styles.muted}>
              {item.quantity} × {formatMoney(item.unitPrice)}
            </Text>
          </View>
          <Text style={styles.label}>{formatMoney(item.amount)}</Text>
        </View>
      ))}

      <Text style={styles.muted}>Submitted {new Date(quote.createdAt).toLocaleString()}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  title: { fontSize: 22, fontWeight: '700' },
  total: { fontSize: 24, fontWeight: '700' },
  row: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: '#eaecf0', paddingVertical: 10, gap: 8 },
  grow: { flex: 1 },
  label: { fontWeight: '600' },
  muted: { color: '#475467' },
  error: { color: '#b42318' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
