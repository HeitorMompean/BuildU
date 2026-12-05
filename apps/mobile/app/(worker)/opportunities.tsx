import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import {
  OPPORTUNITY_STATUS_LABELS,
  createMatchingApi,
  decisionFor,
  distanceLabel,
  remainingLabel,
  scheduleLabel,
} from '../../src/features/matching/index.js';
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

export default function OpportunitiesScreen(): React.JSX.Element {
  const router = useRouter();
  const { matching } = useWorkerApis();
  const [items, setItems] = useState<readonly Awaited<ReturnType<typeof matching.list>>['items'][number][]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [failure, setFailure] = useState<SafeFailure | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (cursor?: string) => {
      setLoading(true);
      setFailure(null);
      try {
        const page = await matching.list({ limit: 20, ...(cursor ? { cursor } : {}) });
        setItems((current) => (cursor ? [...current, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
      } catch (error) {
        setFailure(classifyFailure(error));
      } finally {
        setLoading(false);
      }
    },
    [matching],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const now = Date.now();

  return (
    <WorkerPage title="Opportunities" subtitle="Nearby jobs you can quote for.">
      {failure ? <Notice failure={failure} /> : null}
      {loading && items.length === 0 ? <Loading label="Loading opportunities…" /> : null}
      {!loading && items.length === 0 && !failure ? (
        <EmptyState message="No opportunities right now. Pull the list again later." />
      ) : null}
      {items.map((item) => {
        const decision = decisionFor(item, now);
        return (
          <Card key={item.id}>
            <StatusPill
              label={OPPORTUNITY_STATUS_LABELS[item.status]}
              tone={decision === 'accept' ? 'positive' : decision === 'expired' ? 'warning' : 'neutral'}
            />
            <ActionButton label={item.job.title} variant="secondary" onPress={() => router.push(`/opportunities/${item.id}`)} />
            <Notice
              tone="info"
              failure={{
                message: `${scheduleLabel(item.job.schedule.startAt, item.job.schedule.endAt)} · ${distanceLabel(
                  item.job.distanceMeters,
                )} · ${remainingLabel(item.expiresAt, now)}`,
              }}
            />
          </Card>
        );
      })}
      {nextCursor ? (
        <ActionButton label="Load more" variant="secondary" busy={loading} onPress={() => void load(nextCursor)} />
      ) : null}
    </WorkerPage>
  );
}
