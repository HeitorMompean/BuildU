import { Link, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../../src/auth/auth-provider.js';
import { env } from '../../../src/config/env.js';
import { DisputeForm } from '../../../src/features/disputes/DisputeForm.js';
import {
  bookingLoadMessage,
  createBookingsClient,
  loadBooking,
  type BookingSummaryDto,
} from '../../../src/features/disputes/booking.js';
import { createDisputesClient } from '../../../src/features/disputes/index.js';
import { createRequestKey } from '../../../src/features/reviews/index.js';

/**
 * Booking detail (R09-C additions only): the two post-completion actions.
 * Everything else about this screen remains the shell's responsibility.
 *
 * The booking is read here so the dispute form hides only on a status that is
 * known to be pre-completion. The server still decides eligibility, the window
 * and participation.
 */
export default function CustomerBookingDetailScreen(): React.JSX.Element {
  const params = useLocalSearchParams<{ id?: string }>();
  const bookingId = typeof params.id === 'string' ? params.id : null;
  const { token } = useAuth();
  const [showDispute, setShowDispute] = useState(false);
  const [booking, setBooking] = useState<BookingSummaryDto | null>(null);
  const [loadingBooking, setLoadingBooking] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const bookingsClient = useMemo(
    () => createBookingsClient({ baseUrl: env.apiUrl, getToken: () => token }),
    [token],
  );
  const disputesClient = useMemo(
    () => createDisputesClient({ baseUrl: env.apiUrl, getToken: () => token }),
    [token],
  );
  const disputeKey = useMemo(() => createRequestKey(), [bookingId]);

  useEffect(() => {
    if (!bookingId || !token) {
      setBooking(null);
      setLoadingBooking(false);
      setLoadError(null);
      return;
    }
    let active = true;
    setLoadingBooking(true);
    setLoadError(null);
    void loadBooking(bookingsClient, bookingId).then((result) => {
      if (!active) return;
      if (result.ok) {
        setBooking(result.booking);
        setLoadError(null);
      } else {
        setBooking(null);
        setLoadError(bookingLoadMessage(result.code));
      }
      setLoadingBooking(false);
    });
    return () => {
      active = false;
    };
  }, [bookingId, bookingsClient, token, reloadKey]);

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

      {token && loadingBooking ? (
        <View style={styles.stateRow}>
          <ActivityIndicator />
          <Text style={styles.hint}>Loading booking</Text>
        </View>
      ) : null}

      {token && !loadingBooking && loadError ? (
        <View style={styles.card}>
          <Text accessibilityRole="alert" style={styles.error}>
            {loadError}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try loading the booking again"
            onPress={() => setReloadKey((key) => key + 1)}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.secondaryLabel}>Try again</Text>
          </Pressable>
        </View>
      ) : null}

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

      {showDispute && booking ? (
        <DisputeForm
          bookingId={bookingId}
          bookingStatus={booking.status}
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
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { borderWidth: 1, borderColor: '#d4d4d8', borderRadius: 12, padding: 16, gap: 12 },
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
