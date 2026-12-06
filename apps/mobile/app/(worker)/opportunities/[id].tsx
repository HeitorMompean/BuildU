import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';

import {
  canDecide,
  coarseAreaLabel,
  distanceLabel,
  isExpired,
  quoteDeadlineLabel,
  remainingLabel,
  scheduleLabel,
  type Opportunity,
} from '../../../src/features/matching/index.js';
import { formatMoney } from '../../../src/features/quotes/index.js';
import { useWorkerApis } from '../../../src/features/workers/connect.js';
import { classifyFailure, newIdempotencyKey, type SafeFailure } from '../../../src/features/workers/transport.js';
import {
  ActionButton,
  Card,
  KeyValue,
  Loading,
  Notice,
  StatusPill,
  WorkerPage,
} from '../../../src/features/workers/ui.js';

export default function OpportunityDetailScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { matching, profile: profileApi } = useWorkerApis();
  const [opportunity, setOpportunity] = useState<Opportunity | null>(null);
  const [verified, setVerified] = useState(false);
  const [failure, setFailure] = useState<SafeFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setFailure(null);
    try {
      const [page, profile] = await Promise.all([matching.list({ limit: 50 }), profileApi.getProfile()]);
      const found = page.items.find((item) => item.id === id) ?? null;
      setOpportunity(found);
      setVerified(profile.verificationStatus === 'verified');
      if (!found) {
        setFailure({
          kind: 'not_found',
          message: 'This opportunity is no longer in your list.',
          retryable: false,
        });
      }
    } catch (error) {
      setFailure(classifyFailure(error));
    }
  }, [id, matching, profileApi]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = (action: 'accept' | 'decline') => {
    if (!opportunity) return;
    const execute = async () => {
      setBusy(true);
      setFailure(null);
      try {
        if (action === 'accept') {
          const accepted = await matching.accept(opportunity.id, opportunity.version, newIdempotencyKey());
          setNotice(
            'deadline' in accepted && typeof accepted.deadline === 'string'
              ? quoteDeadlineLabel(accepted.deadline)
              : 'Opportunity accepted. Send your quote next.',
          );
          router.push(`/quotes/new/${opportunity.job.jobId}`);
        } else {
          await matching.decline(opportunity.id, opportunity.version, newIdempotencyKey());
          setNotice('Opportunity declined.');
          setOpportunity({ ...opportunity, status: 'declined' });
        }
      } catch (error) {
        setFailure(classifyFailure(error));
      } finally {
        setBusy(false);
      }
    };
    if (action === 'accept') {
      Alert.alert('Accept this opportunity?', 'You will be asked to send a quote to the customer.', [
        { text: 'Not yet', style: 'cancel' },
        { text: 'Accept', onPress: () => void execute() },
      ]);
    } else {
      Alert.alert('Decline this opportunity?', 'It will be removed from your list.', [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Decline', style: 'destructive', onPress: () => void execute() },
      ]);
    }
  };

  if (!opportunity) {
    return (
      <WorkerPage title="Opportunity">
        {failure ? <Notice failure={failure} /> : <Loading />}
        {failure ? <ActionButton label="Back to opportunities" variant="secondary" onPress={() => router.back()} /> : null}
      </WorkerPage>
    );
  }

  const job = opportunity.job;
  const expired = isExpired(opportunity, Date.now());
  const decidable = verified && canDecide(opportunity, Date.now());

  return (
    <WorkerPage title={job.title} subtitle="Approximate location until the job is assigned.">
      {notice ? <Notice tone="info" failure={{ message: notice }} /> : null}
      {failure ? <Notice failure={failure} /> : null}
      <Card>
        <StatusPill label={opportunity.status} tone={expired ? 'warning' : 'positive'} />
        <KeyValue label="When" value={scheduleLabel(job.schedule.startAt, job.schedule.endAt)} />
        <KeyValue label="Area" value={`${coarseAreaLabel(job.approximateArea)} · ${distanceLabel(job.distanceMeters)}`} />
        <KeyValue label="Budget" value={job.budget ? formatMoney(job.budget) : 'Open to quotes'} />
        <KeyValue label="Expires" value={remainingLabel(opportunity.expiresAt, Date.now())} />
      </Card>
      {!verified ? (
        <Notice
          tone="info"
          failure={{ message: 'Only verified workers can accept opportunities. Finish verification first.' }}
        />
      ) : null}
      <ActionButton label="Accept and quote" disabled={!decidable} busy={busy} onPress={() => act('accept')} />
      <ActionButton
        label="Decline"
        variant="secondary"
        disabled={busy || expired || opportunity.status !== 'open'}
        onPress={() => act('decline')}
      />
    </WorkerPage>
  );
}
