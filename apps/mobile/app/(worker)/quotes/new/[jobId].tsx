import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  createQuoteApi,
  draftAmountMinor,
  emptyLineItem,
  formatMoney,
  isMinorAmount,
  quoteTotalMinor,
  validUntilFromNow,
  validateDraft,
  type DraftLineItem,
} from '../../../../src/features/quotes/index.js';
import { createIdempotencyKey, createSubmissionGuard } from '../../../../src/features/workers/index.js';
import { useWorkerHttp } from '../../../../src/features/workers/hooks.js';

const guard = createSubmissionGuard();

export default function NewQuoteScreen(): React.JSX.Element {
  const { jobId, currency } = useLocalSearchParams<{ jobId: string; currency?: string }>();
  const router = useRouter();
  const { http, signedIn } = useWorkerHttp();
  const api = createQuoteApi(http);

  const [items, setItems] = useState<readonly DraftLineItem[]>([emptyLineItem()]);
  const [message, setMessage] = useState('');
  const [hours, setHours] = useState('48');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const update = (index: number, patch: Partial<DraftLineItem>) => {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const total = (() => {
    try {
      if (!isMinorAmount(items.map((item) => item.unitAmountMinor).join(''))) return null;
      return quoteTotalMinor(
        items.map((item) => ({
          description: item.description,
          quantity: Number(item.quantity),
          unitAmountMinor: item.unitAmountMinor,
        })),
      );
    } catch {
      return null;
    }
  })();

  const submit = () => {
    const invalid = validateDraft(items);
    if (invalid) {
      setError(invalid);
      return;
    }
    if (!jobId) {
      setError('Missing job.');
      return;
    }
    void guard(async () => {
      setBusy(true);
      setError(null);
      try {
        const quote = await api.submit(
          jobId,
          {
            lineItems: items.map((item) => ({
              description: item.description.trim(),
              quantity: Number(item.quantity),
              unitAmountMinor: item.unitAmountMinor,
            })),
            validUntil: validUntilFromNow(new Date(), Number(hours) || 48),
            ...(message.trim() ? { message: message.trim() } : {}),
          },
          createIdempotencyKey(),
        );
        router.replace(`/quotes/${quote.id}`);
      } catch {
        // Keep the draft and the error visible so the worker can retry.
        setError('Could not send the quote. Check your connection and try again.');
      } finally {
        setBusy(false);
      }
    });
  };

  if (!signedIn) return <View style={styles.centered}><Text>Sign in to send a quote.</Text></View>;

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Quote for this job</Text>
      <Text style={styles.muted}>Prices are entered in minor units (for example 4500 = 45.00).</Text>

      {items.map((item, index) => (
        <View key={index} style={styles.card}>
          <Text style={styles.label}>Line {index + 1}</Text>
          <TextInput
            accessibilityLabel={`Line ${index + 1} description`}
            placeholder="What is included"
            value={item.description}
            onChangeText={(value) => update(index, { description: value })}
            style={styles.input}
          />
          <View style={styles.row}>
            <TextInput
              accessibilityLabel={`Line ${index + 1} quantity`}
              keyboardType="number-pad"
              value={item.quantity}
              onChangeText={(value) => update(index, { quantity: value })}
              style={[styles.input, styles.quantity]}
            />
            <TextInput
              accessibilityLabel={`Line ${index + 1} unit price in minor units`}
              keyboardType="number-pad"
              placeholder="Unit price (minor units)"
              value={item.unitAmountMinor}
              onChangeText={(value) => update(index, { unitAmountMinor: value.replace(/[^0-9]/g, '') })}
              style={[styles.input, styles.price]}
            />
          </View>
          <Text style={styles.muted}>
            {draftAmountMinor(item)
              ? currency
                ? formatMoney({ amountMinor: draftAmountMinor(item)!, currency })
                : `${draftAmountMinor(item)} minor units`
              : 'Enter a quantity and unit price'}
          </Text>
          {items.length > 1 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setItems((current) => current.filter((_, i) => i !== index))}
            >
              <Text style={styles.remove}>Remove line</Text>
            </Pressable>
          ) : null}
        </View>
      ))}

      <Pressable
        accessibilityRole="button"
        style={styles.secondary}
        onPress={() => setItems((current) => [...current, emptyLineItem()])}
      >
        <Text>Add line item</Text>
      </Pressable>

      <Text style={styles.label}>Message to the customer (optional)</Text>
      <TextInput
        accessibilityLabel="Message to the customer"
        multiline
        value={message}
        onChangeText={setMessage}
        style={[styles.input, styles.multiline]}
      />

      <Text style={styles.label}>Expires after (hours)</Text>
      <TextInput
        accessibilityLabel="Quote validity in hours"
        keyboardType="number-pad"
        value={hours}
        onChangeText={(value) => setHours(value.replace(/[^0-9]/g, ''))}
        style={styles.input}
      />

      <Text style={styles.total}>
        Total: {total ? (currency ? formatMoney({ amountMinor: total, currency }) : `${total} minor units`) : '—'}
      </Text>

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}

      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={submit}
        style={[styles.primary, busy && styles.disabled]}
      >
        <Text style={styles.primaryText}>{busy ? 'Sending…' : 'Send quote'}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  title: { fontSize: 22, fontWeight: '700' },
  card: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 12, padding: 12, gap: 8 },
  label: { fontWeight: '600', marginTop: 4 },
  input: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 10, padding: 12 },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 8 },
  quantity: { flex: 1 },
  price: { flex: 2 },
  muted: { color: '#475467' },
  remove: { color: '#b42318', paddingVertical: 6 },
  total: { fontSize: 18, fontWeight: '700', marginTop: 8 },
  error: { color: '#b42318' },
  primary: { backgroundColor: '#175cd3', padding: 14, borderRadius: 12, alignItems: 'center' },
  primaryText: { color: '#fff', fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: '#d0d5dd', padding: 12, borderRadius: 12, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
