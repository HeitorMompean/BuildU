import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import {
  BOOKING_STATUS_LABELS,
  bookingScheduleLabel,
  bookingTotalLabel,
  createBookingsApi,
} from '../../src/features/bookings/index.js';
import { useWorkerApis } from '../../src/features/workers/connect.js';
import { classifyFailure, type SafeFailure } from '../../src/features/workers/transport.js';
import {
  ActionButton,
  Card,
  EmptyState,
  Loading,
  Notice,
  StatusPill,
  WorkerPage,
} from '../../src/features/workers/ui.js';

type BookingItem = Awaited<ReturnType<ReturnType<typeof createBookingsApi>['list']>>['items'][number];

export default function WorkerBookingsScreen(): React.JSX.Element {
  const router = useRouter();
  const { bookings } = useWorkerApis();
  const [items, setItems] = useState<readonly BookingItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [failure, setFailure] = useState<SafeFailure | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (cursor?: string) => {
      setLoading(true);
      setFailure(null);
      try {
        const page = await bookings.list({ limit: 20, ...(cursor ? { cursor } : {}) });
        setItems((current) => (cursor ? [...current, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
      } catch (error) {
        setFailure(classifyFailure(error));
      } finally {
        setLoading(false);
      }
    },
    [bookings],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <WorkerPage title="My bookings" subtitle="Assigned work and its current state.">
      {failure ? <Notice failure={failure} /> : null}
      {loading && items.length === 0 ? <Loading label="Loading bookings…" /> : null}
      {!loading && items.length === 0 && !failure ? <EmptyState message="No assigned bookings yet." /> : null}
      {items.map((booking) => (
        <Card key={booking.id}>
          <StatusPill
            label={BOOKING_STATUS_LABELS[booking.status]}
            tone={booking.status === 'completed' ? 'positive' : booking.status === 'cancelled' ? 'danger' : 'neutral'}
          />
          <Notice
            tone="info"
            failure={{ message: `${bookingScheduleLabel(booking)} · ${bookingTotalLabel(booking)}` }}
          />
          <ActionButton
            label="Open booking"
            variant="secondary"
            onPress={() => router.push(`/bookings/${booking.id}`)}
          />
        </Card>
      ))}
      {nextCursor ? (
        <ActionButton label="Load more" variant="secondary" busy={loading} onPress={() => void load(nextCursor)} />
      ) : null}
    </WorkerPage>
  );
}
