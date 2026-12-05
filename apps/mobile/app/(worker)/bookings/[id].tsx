import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import {
  BOOKING_STATUS_LABELS,
  availableBookingActions,
  bookingActionConfirmation,
  bookingActionLabel,
  bookingScheduleLabel,
  bookingTimeline,
  bookingTotalLabel,
  requiresCancellationReason,
  serviceLocationNote,
  validateCancellationReason,
  type BookingAction,
} from '../../../src/features/bookings/index.js';
import { useWorkerApis } from '../../../src/features/workers/connect.js';
import { classifyFailure, newIdempotencyKey, type SafeFailure } from '../../../src/features/workers/transport.js';
import { useResource } from '../../../src/features/workers/use-resource.js';
import {
  ActionButton,
  Card,
  Field,
  InlineError,
  KeyValue,
  Loading,
  Notice,
  StatusPill,
  WorkerPage,
} from '../../../src/features/workers/ui.js';

export default function BookingDetailScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { bookings } = useWorkerApis();
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<SafeFailure | null>(null);
  const [busyAction, setBusyAction] = useState<BookingAction | null>(null);

  const load = useCallback(() => {
    if (!id) return Promise.reject(new Error('missing booking id'));
    return bookings.get(id);
  }, [id, bookings]);

  const resource = useResource(load, [load]);

  if (resource.state.status === 'loading') {
    return (
      <WorkerPage title="Booking">
        <Loading label="Loading booking…" />
      </WorkerPage>
    );
  }
  if (resource.state.status === 'error') {
    return (
      <WorkerPage title="Booking">
        <Notice failure={resource.state.failure} />
        <ActionButton label="Try again" variant="secondary" onPress={resource.reload} />
      </WorkerPage>
    );
  }

  const booking = resource.state.data;
  const actions = availableBookingActions(booking.status);
  const reasonError = requiresCancellationReason('cancel') ? validateCancellationReason(reason) : null;

  const execute = async (action: BookingAction) => {
    if (action === 'cancel') {
      const invalid = validateCancellationReason(reason);
      if (invalid) {
        setFailure({ kind: 'validation', message: invalid, retryable: false });
        return;
      }
    }
    setBusyAction(action);
    setFailure(null);
    try {
      const key = newIdempotencyKey();
      const updated =
        action === 'start'
          ? await bookings.start(booking.id, booking.version, key)
          : action === 'complete'
            ? await bookings.complete(booking.id, booking.version, key)
            : await bookings.cancel(booking.id, booking.version, reason.trim(), key);
      resource.setData(updated);
    } catch (error) {
      setFailure(classifyFailure(error));
      // A stale version must be reloaded before another attempt.
      if (classifyFailure(error).kind === 'conflict') resource.reload();
    } finally {
      setBusyAction(null);
    }
  };

  const confirm = (action: BookingAction) => {
    const confirmation = bookingActionConfirmation(action);
    Alert.alert(confirmation.title, confirmation.message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: bookingActionLabel(action),
        style: confirmation.destructive ? 'destructive' : 'default',
        onPress: () => void execute(action),
      },
    ]);
  };

  return (
    <WorkerPage title="Booking" subtitle={bookingTimeline(booking)}>
      {failure ? <Notice failure={failure} /> : null}
      <Card>
        <StatusPill
          label={BOOKING_STATUS_LABELS[booking.status]}
          tone={booking.status === 'completed' ? 'positive' : booking.status === 'cancelled' ? 'danger' : 'neutral'}
        />
        <KeyValue label="Schedule" value={bookingScheduleLabel(booking)} />
        <KeyValue label="Total" value={bookingTotalLabel(booking)} />
      </Card>

      {actions.includes('cancel') ? (
        <Card>
          <Field
            label="Cancellation reason"
            value={reason}
            multiline
            onChangeText={setReason}
            error={busyAction === 'cancel' && reasonError ? reasonError : undefined}
          />
          <InlineError message={reason.trim().length > 0 ? reasonError ?? undefined : undefined} />
        </Card>
      ) : null}

      <Notice tone="info" failure={{ message: serviceLocationNote() }} />

      {actions.length === 0 ? (
        <Notice tone="info" failure={{ message: 'No actions are available for this booking.' }} />
      ) : null}
      {actions.map((action) => (
        <ActionButton
          key={action}
          label={bookingActionLabel(action)}
          variant={action === 'cancel' ? 'danger' : 'primary'}
          busy={busyAction === action}
          disabled={busyAction !== null && busyAction !== action}
          onPress={() => confirm(action)}
        />
      ))}
    </WorkerPage>
  );
}
