import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useAuth } from '../../../src/auth/auth-provider.js';
import { env } from '../../../src/config/env.js';
import {
  MAX_COMMENT_LENGTH,
  ReviewApiError,
  createRequestKey,
  createReviewsClient,
  reviewErrorMessage,
  submitReview,
  validateReview,
  type ReviewDto,
} from '../../../src/features/reviews/index.js';

/**
 * Customer review form (R09-C).
 *
 * Eligibility, duplicate prevention and participant checks all live on the
 * server; the form validates locally, sends one idempotency key per attempt,
 * and turns a 409 into plain copy instead of a retry loop.
 */
export default function CustomerReviewScreen(): React.JSX.Element {
  const router = useRouter();
  const params = useLocalSearchParams<{ bookingId?: string }>();
  const bookingId = typeof params.bookingId === 'string' ? params.bookingId : null;
  const { token } = useAuth();

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [requestKey, setRequestKey] = useState(createRequestKey);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<ReviewDto | null>(null);

  const client = useMemo(
    () => createReviewsClient({ baseUrl: env.apiUrl, getToken: () => token }),
    [token],
  );

  // A changed form is a different request: never replay an old key with new
  // content (the server would reject it as a key reuse).
  useEffect(() => {
    setRequestKey(createRequestKey());
  }, [rating, comment]);

  const onSubmit = async (): Promise<void> => {
    const validation = validateReview({ rating, comment });
    if (!validation.ok) {
      setMessage(validation.message);
      return;
    }
    if (!bookingId || !token) return;
    setSubmitting(true);
    setMessage(null);
    try {
      setSubmitted(await submitReview(client, bookingId, { rating, comment }, requestKey));
    } catch (error) {
      const code = error instanceof ReviewApiError ? error.code : null;
      setMessage(reviewErrorMessage(code));
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit = Boolean(bookingId) && Boolean(token) && !submitting;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        Leave a review
      </Text>

      {!bookingId ? (
        <Text accessibilityRole="alert" style={styles.error}>
          This booking could not be found.
        </Text>
      ) : null}

      {!token ? (
        <Text style={styles.hint}>Sign in to review this booking.</Text>
      ) : null}

      {submitted ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Thank you</Text>
          <Text style={styles.hint}>Your rating of {submitted.rating} out of 5 has been saved.</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.back()}
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
          >
            <Text style={styles.buttonLabel}>Back to booking</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>How did it go?</Text>
            <View style={styles.ratingRow}>
              {[1, 2, 3, 4, 5].map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityLabel={`${value} out of 5`}
                  accessibilityState={{ checked: rating === value, disabled: submitting }}
                  disabled={submitting}
                  onPress={() => setRating(value)}
                  style={({ pressed }) => [
                    styles.ratingButton,
                    rating >= value && styles.ratingButtonSelected,
                    pressed && styles.buttonPressed,
                  ]}
                >
                  <Text style={rating >= value ? styles.ratingLabelSelected : styles.ratingLabel}>
                    {value}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.hint}>{rating === 0 ? 'Choose a rating from 1 to 5.' : `${rating} out of 5`}</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Anything to add?</Text>
            <TextInput
              accessibilityLabel="Review comment"
              multiline
              maxLength={MAX_COMMENT_LENGTH}
              value={comment}
              onChangeText={setComment}
              placeholder="Optional: describe the work"
              style={styles.input}
            />
            <Text style={styles.hint}>
              {comment.length}/{MAX_COMMENT_LENGTH}
            </Text>
          </View>

          {message ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {message}
            </Text>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSubmit }}
            disabled={!canSubmit}
            onPress={() => void onSubmit()}
            style={({ pressed }) => [
              styles.button,
              !canSubmit && styles.buttonDisabled,
              pressed && styles.buttonPressed,
            ]}
          >
            {submitting ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonLabel}>Submit review</Text>}
          </Pressable>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 16 },
  title: { fontSize: 28, fontWeight: '700' },
  card: { borderWidth: 1, borderColor: '#d4d4d8', borderRadius: 12, padding: 16, gap: 12 },
  cardTitle: { fontSize: 17, fontWeight: '600' },
  hint: { fontSize: 14, color: '#52525b', lineHeight: 20 },
  error: { fontSize: 14, color: '#b91c1c', lineHeight: 20 },
  ratingRow: { flexDirection: 'row', gap: 8 },
  ratingButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#a1a1aa',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingButtonSelected: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  ratingLabel: { color: '#3f3f46', fontWeight: '600' },
  ratingLabelSelected: { color: '#ffffff', fontWeight: '700' },
  input: {
    minHeight: 120,
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 8,
    padding: 12,
    textAlignVertical: 'top',
  },
  button: {
    alignSelf: 'flex-start',
    backgroundColor: '#1d4ed8',
    borderRadius: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  buttonDisabled: { backgroundColor: '#a1a1aa' },
  buttonPressed: { opacity: 0.85 },
  buttonLabel: { color: '#ffffff', fontWeight: '600' },
});
