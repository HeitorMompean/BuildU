import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  coarseLocationLabel,
  conflictMessage,
  createOpportunityApi,
  decisionState,
  scheduleLabel,
  type Opportunity,
} from '../../../src/features/matching/index.js';
import { formatMoney } from '../../../src/features/quotes/index.js';
import {
  createIdempotencyKey,
  createSubmissionGuard,
} from '../../../src/features/workers/index.js';
import { useWorkerHttp } from '../../../src/features/workers/hooks.js';

const guard = createSubmissionGuard();

export default function OpportunityDetailScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { http, signedIn } = useWorkerHttp();
  const api = createOpportunityApi(http);
  const [opportunity, setOpportunity] = useState<Opportunity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      // The contract has no single-opportunity read, so match it in the first page.
      const page = await api.list({ limit: 50 });
      setOpportunity(page.items.find((item) => item.id === id) ?? null);
      setError(page.items.some((item) => item.id === id) ? null : 'This opportunity is no longer available.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load this opportunity.');
    }
  }, [id, http]);

  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  const decide = (action: 'accept' | 'decline') => {
    if (!opportunity) return;
    Alert.alert(
      action === 'accept' ? 'Accept this opportunity?' : 'Decline this opportunity?',
      action === 'accept'
        ? 'You will be able to send a quote to the customer.'
        : 'It will be removed from your list.',
      [
        { text: 'Keep looking', style: 'cancel' },
        {
          text: action === 'accept' ? 'Accept' : 'Decline',
          style: action === 'decline' ? 'destructive' : 'default',
          onPress: () => {
            void guard(async () => {
              setBusy(true);
              setError(null);
              try {
                const key = createIdempotencyKey();
                const updated =
                  action === 'accept'
                    ? await api.accept(opportunity.id, { version: opportunity.version }, key)
                    : await api.decline(opportunity.id, { version: opportunity.version }, key);
                setOpportunity(updated);
              } catch (failure) {
                setError(conflictMessage(failure));
              } finally {
                setBusy(false);
              }
            });
          },
        },
      ],
    );
  };

  if (!signedIn) return <View style={styles.centered}><Text>Sign in to view this opportunity.</Text></View>;
  if (!opportunity) {
    return (
      <View style={styles.centered}>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : <ActivityIndicator />}
      </View>
    );
  }

  const decision = decisionState(opportunity, { now: new Date(), verificationStatus: 'verified' });
  const job = opportunity.job;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>{job.title}</Text>
      <Text style={styles.muted}>{scheduleLabel(job)}</Text>
      <Text style={styles.muted}>{coarseLocationLabel(job)}</Text>
      <Text style={styles.muted}>{job.budget ? `Budget ${formatMoney(job.budget)}` : 'Budget open'}</Text>
      <Text style={styles.section}>Status: {opportunity.status}</Text>

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}

      <Pressable
        accessibilityRole="button"
        disabled={!decision.canAccept || busy}
        onPress={() => decide('accept')}
        style={[styles.primary, (!decision.canAccept || busy) && styles.disabled]}
      >
        <Text style={styles.primaryText}>{busy ? 'Saving…' : 'Accept opportunity'}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={!decision.canDecline || busy}
        onPress={() => decide('decline')}
        style={[styles.secondary, (!decision.canDecline || busy) && styles.disabled]}
      >
        <Text>Decline</Text>
      </Pressable>
      {decision.reason ? <Text style={styles.muted}>{decision.reason}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  title: { fontSize: 22, fontWeight: '700' },
  section: { marginTop: 12, fontWeight: '600' },
  muted: { color: '#475467' },
  error: { color: '#b42318', marginTop: 8 },
  primary: { backgroundColor: '#175cd3', padding: 14, borderRadius: 12, alignItems: 'center', marginTop: 12 },
  primaryText: { color: '#fff', fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: '#d0d5dd', padding: 14, borderRadius: 12, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
