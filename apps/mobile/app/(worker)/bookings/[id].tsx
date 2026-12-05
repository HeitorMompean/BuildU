import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  actionConfirmation,
  actionLabel,
  allowedActions,
  createBookingApi,
  isConflict,
  requiresReason,
  scheduleLabel,
  statusLabel,
  validateReason,
  type Booking,
  type BookingAction,
} from '../../../src/features/bookings/index.js';
import { formatMoney } from '../../../src/features/quotes/index.js';
import { createSubmissionGuard } from '../../../src/features/workers/index.js';
import { useWorkerHttp } from '../../../src/features/workers/hooks.js';

const guard = createSubmissionGuard();

export default function BookingDetailScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { http, signedIn } = useWorkerHttp();
  const api = createBookingApi(http);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setBooking(await api.get(id));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load this booking.');
    }
  }, [id, http]);

  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  const run = (action: BookingAction) => {
    if (!booking) return;
    if (requiresReason(action)) {
      const invalid = validateReason(reason);
      if (invalid) {
        setError(invalid);
        return;
      }
    }
    const confirmation = actionConfirmation(action);
    Alert.alert(confirmation.title, confirmation.message, [
      { text: 'Not now', style: 'cancel' },
      {
        text: actionLabel(action),
        style: action === 'cancel' ? 'destructive' : 'default',
        onPress: () => {
          void guard(async () => {
            setBusy(true);
            setError(null);
            try {
              const version = { version: booking.version };
              const updated =
                action === 'start'
                  ? await api.start(booking.id, version)
                  : action === 'complete'
                    ? await api.complete(booking.id, version)
                    : await api.cancel(booking.id, { version: booking.version, reason: reason.trim() });
              setBooking(updated);
            } catch (failure) {
              setError(
                isConflict(failure)
                  ? 'This booking changed while you were looking at it. Reload and check the current state.'
                  : 'Could not update this booking. Check your connection and retry.',
              );
            } finally {
              setBusy(false);
            }
          });
        },
      },
    ]);
  };

  if (!signedIn) return <View style={styles.centered}><Text>Sign in to view this booking.</Text></View>;
  if (!booking) {
    return (
      <View style={styles.centered}>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : <ActivityIndicator />}
      </View>
    );
  }

  const actions = allowedActions(booking);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>{statusLabel(booking.status)}</Text>
      <Text style={styles.muted}>{scheduleLabel(booking)}</Text>
      <Text style={styles.total}>{formatMoney(booking.total)}</Text>

      {actions.includes('cancel') ? (
        <View style={styles.card}>
          <Text style={styles.label}>Cancellation reason</Text>
          <TextInput
            accessibilityLabel="Cancellation reason"
            value={reason}
            onChangeText={setReason}
            style={styles.input}
            multiline
          />
        </View>
      ) : null}

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}

      {actions.map((action) => (
        <Pressable
          key={action}
          accessibilityRole="button"
          disabled={busy}
          onPress={() => run(action)}
          style={[
            action === 'cancel' ? styles.destructive : styles.primary,
            busy && styles.disabled,
          ]}
        >
          <Text style={action === 'cancel' ? styles.destructiveText : styles.primaryText}>
            {busy ? 'Saving…' : actionLabel(action)}
          </Text>
        </Pressable>
      ))}

      {actions.length === 0 ? (
        <Text style={styles.muted}>No actions are available for this booking.</Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  title: { fontSize: 22, fontWeight: '700' },
  total: { fontSize: 24, fontWeight: '700' },
  card: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 12, padding: 12, gap: 6, marginTop: 8 },
  label: { fontWeight: '600' },
  input: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 10, padding: 12, minHeight: 72, textAlignVertical: 'top' },
  muted: { color: '#475467' },
  error: { color: '#b42318' },
  primary: { backgroundColor: '#175cd3', padding: 14, borderRadius: 12, alignItems: 'center' },
  primaryText: { color: '#fff', fontWeight: '600' },
  destructive: { borderWidth: 1, borderColor: '#d92d20', padding: 14, borderRadius: 12, alignItems: 'center' },
  destructiveText: { color: '#b42318', fontWeight: '600' },
  disabled: { opacity: 0.5 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
