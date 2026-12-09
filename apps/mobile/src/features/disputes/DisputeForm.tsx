import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  DISPUTE_REASON_LABELS,
  DISPUTE_REASONS,
  DisputeApiError,
  MAX_DESCRIPTION,
  canOpenDispute,
  disputeErrorMessage,
  disputeStatusLabel,
  openDispute,
  validateDispute,
  type DisputeDto,
  type DisputeReason,
  type DisputesClient,
} from './index.js';

interface DisputeFormProps {
  readonly bookingId: string;
  /** Omit when the caller has not loaded the booking; the server decides. */
  readonly bookingStatus?: string | null;
  readonly client: DisputesClient;
  readonly idempotencyKey: string;
}

/**
 * Dispute intake (R09-C).
 *
 * Evidence is intentionally not selected here: there is no media picker in the
 * app yet, and the server only accepts ids the caller already uploaded for a
 * dispute. The form therefore submits the account only.
 */
export function DisputeForm({
  bookingId,
  bookingStatus,
  client,
  idempotencyKey,
}: DisputeFormProps): React.JSX.Element {
  const [reason, setReason] = useState<DisputeReason>('quality');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [opened, setOpened] = useState<DisputeDto | null>(null);

  if (!canOpenDispute(bookingStatus ? { status: bookingStatus } : null)) {
    return (
      <Text style={styles.hint}>
        A dispute can be opened once this booking is completed.
      </Text>
    );
  }

  if (opened) {
    return (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Report received</Text>
        <Text style={styles.hint}>
          Status: {disputeStatusLabel(opened.status)}. Our team will review the details.
        </Text>
      </View>
    );
  }

  const onSubmit = async (): Promise<void> => {
    const validation = validateDispute({ reason, description });
    if (!validation.ok) {
      setMessage(validation.message);
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      setOpened(await openDispute(client, bookingId, { reason, description }, idempotencyKey));
    } catch (error) {
      const code = error instanceof DisputeApiError ? error.code : null;
      setMessage(disputeErrorMessage(code));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Report a problem</Text>
      <Text style={styles.hint}>
        Only you and our support team can see this report.
      </Text>

      <View accessibilityRole="radiogroup" style={styles.reasonList}>
        {DISPUTE_REASONS.map((value) => (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityLabel={DISPUTE_REASON_LABELS[value]}
            accessibilityState={{ checked: reason === value, disabled: submitting }}
            disabled={submitting}
            onPress={() => setReason(value)}
            style={({ pressed }) => [
              styles.reason,
              reason === value && styles.reasonSelected,
              pressed && styles.pressed,
            ]}
          >
            <Text style={reason === value ? styles.reasonLabelSelected : styles.reasonLabel}>
              {DISPUTE_REASON_LABELS[value]}
            </Text>
          </Pressable>
        ))}
      </View>

      <TextInput
        accessibilityLabel="What went wrong?"
        multiline
        maxLength={MAX_DESCRIPTION}
        value={description}
        onChangeText={setDescription}
        placeholder="What went wrong?"
        style={styles.input}
      />

      {message ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {message}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: submitting }}
        disabled={submitting}
        onPress={() => void onSubmit()}
        style={({ pressed }) => [styles.button, submitting && styles.buttonDisabled, pressed && styles.pressed]}
      >
        {submitting ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonLabel}>Submit report</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: '#d4d4d8', borderRadius: 12, padding: 16, gap: 12 },
  cardTitle: { fontSize: 17, fontWeight: '600' },
  hint: { fontSize: 14, color: '#52525b', lineHeight: 20 },
  error: { fontSize: 14, color: '#b91c1c', lineHeight: 20 },
  reasonList: { gap: 8 },
  reason: { borderWidth: 1, borderColor: '#d4d4d8', borderRadius: 8, padding: 12 },
  reasonSelected: { borderColor: '#1d4ed8', backgroundColor: '#eff6ff' },
  reasonLabel: { color: '#3f3f46' },
  reasonLabelSelected: { color: '#1d4ed8', fontWeight: '600' },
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
  pressed: { opacity: 0.85 },
  buttonLabel: { color: '#ffffff', fontWeight: '600' },
});
