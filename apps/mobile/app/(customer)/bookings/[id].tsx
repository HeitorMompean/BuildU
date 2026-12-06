import { Link, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../../src/auth/auth-provider.js';
import { env } from '../../../src/config/env.js';
import { DisputeForm } from '../../../src/features/disputes/DisputeForm.js';
import { createDisputesClient } from '../../../src/features/disputes/index.js';
import { createRequestKey } from '../../../src/features/reviews/index.js';

/**
 * Booking detail (R09-C additions only): the two post-completion actions.
 * Everything else about this screen remains the shell's responsibility.
 */
export default function CustomerBookingDetailScreen(): React.JSX.Element {
  const params = useLocalSearchParams<{ id?: string }>();
  const bookingId = typeof params.id === 'string' ? params.id : null;
  const { token } = useAuth();
  const [showDispute, setShowDispute] = useState(false);
  // The booking itself is not loaded here; the server decides eligibility and
  // a not-completed booking receives a 409 the form can explain.
  const bookingStatus = 'completed';

  const disputesClient = useMemo(
    () => createDisputesClient({ baseUrl: env.apiUrl, getToken: () => token }),
    [token],
  );
  const disputeKey = useMemo(() => createRequestKey(), [bookingId]);

  if (!bookingId) {
    return (
      <View style={styles.container}>
        <Text accessibilityRole="alert" style={styles.error}>
          This booking could not be found.
        </Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        Booking
      </Text>

      {!token ? <Text style={styles.hint}>Sign in to manage this booking.</Text> : null}

      <Link
        href={{ pathname: '/(customer)/reviews/[bookingId]', params: { bookingId } }}
        asChild
      >
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Leave a review"
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text style={styles.buttonLabel}>Leave a review</Text>
        </Pressable>
      </Link>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: showDispute }}
        onPress={() => setShowDispute((open) => !open)}
        style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
      >
        <Text style={styles.secondaryLabel}>{showDispute ? 'Hide report form' : 'Report a problem'}</Text>
      </Pressable>

      {showDispute ? (
        <DisputeForm
          bookingId={bookingId}
          bookingStatus={bookingStatus}
          client={disputesClient}
          idempotencyKey={disputeKey}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 16 },
  title: { fontSize: 28, fontWeight: '700' },
  hint: { fontSize: 14, color: '#52525b', lineHeight: 20 },
  error: { fontSize: 14, color: '#b91c1c' },
  button: {
    alignSelf: 'flex-start',
    backgroundColor: '#1d4ed8',
    borderRadius: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  buttonLabel: { color: '#ffffff', fontWeight: '600' },
  secondaryButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#1d4ed8',
    borderRadius: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  secondaryLabel: { color: '#1d4ed8', fontWeight: '600' },
  pressed: { opacity: 0.85 },
});
