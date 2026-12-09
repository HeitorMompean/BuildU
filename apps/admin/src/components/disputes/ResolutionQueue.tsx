'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  AdminDisputeApiError,
  OUTCOMES,
  applyResolution,
  createAdminDisputesClient,
  disputeErrorMessage,
  filterDisputes,
  isResolvable,
  outcomeLabel,
  resolutionInput,
  type AdminDispute,
  type DisputeOutcome,
  type DisputeStatus,
} from '../../features/disputes/index';

/**
 * Dispute resolution queue (R09-C).
 *
 * Resolution records an outcome and a summary only. The UI makes no payment
 * action available and says so next to the form; the booking status is not
 * changed by resolving a dispute.
 */
export function ResolutionQueue(): React.JSX.Element {
  const client = useMemo(() => createAdminDisputesClient(), []);
  const [items, setItems] = useState<readonly AdminDispute[]>([]);
  const [filter, setFilter] = useState<DisputeStatus | 'all'>('open');
  const [summaries, setSummaries] = useState<Record<string, string>>({});
  const [outcomes, setOutcomes] = useState<Record<string, DisputeOutcome>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const page = await client.list({ limit: 50 });
      setItems(page.items);
    } catch (caught) {
      setError(disputeErrorMessage(caught instanceof AdminDisputeApiError ? caught.code : null));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const onResolve = async (dispute: AdminDispute): Promise<void> => {
    const input = resolutionInput(
      dispute,
      outcomes[dispute.id] ?? 'no_action',
      summaries[dispute.id] ?? '',
    );
    if (!input.ok) {
      setError(input.message);
      return;
    }
    setBusyId(dispute.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await client.resolve(dispute.id, input.value);
      setItems((current) => applyResolution(current, updated));
      setNotice('Resolution recorded. No refund or transfer was made.');
    } catch (caught) {
      const code = caught instanceof AdminDisputeApiError ? caught.code : null;
      setError(disputeErrorMessage(code));
      if (code === 'STALE_VERSION') await load();
    } finally {
      setBusyId(null);
    }
  };

  const visible = filterDisputes(items, filter);

  return (
    <section aria-labelledby="dispute-queue-heading" style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <h2 id="dispute-queue-heading" style={{ fontSize: 20, margin: 0 }}>
          Disputes
        </h2>
        <button type="button" onClick={() => void load()} disabled={loading}>
          {loading ? 'Loading…' : 'Reload'}
        </button>
        {(['open', 'under_review', 'resolved', 'all'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {value === 'under_review' ? 'Under review' : value}
          </button>
        ))}
      </div>

      <p style={{ margin: 0, color: '#52525b', fontSize: 13 }}>
        Resolving records an outcome only. Refunds and payouts are separate, audited finance actions
        and are never triggered here.
      </p>

      {error ? (
        <p role="alert" style={{ color: '#b91c1c' }}>
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" style={{ color: '#15803d' }}>
          {notice}
        </p>
      ) : null}

      {!loading && visible.length === 0 ? <p>No disputes match this filter.</p> : null}

      <div style={{ display: 'grid', gap: 12 }}>
        {visible.map((dispute) => {
          const resolvable = isResolvable(dispute.status);
          return (
            <article
              key={dispute.id}
              aria-labelledby={`dispute-${dispute.id}-title`}
              style={{ border: '1px solid #e4e4e7', borderRadius: 8, padding: 16, display: 'grid', gap: 8 }}
            >
              <h3 id={`dispute-${dispute.id}-title`} style={{ margin: 0, fontSize: 16 }}>
                {dispute.reason.replace(/_/g, ' ')} · {dispute.status.replace(/_/g, ' ')}
              </h3>
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{dispute.description}</p>
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: 4 }}>
                <dt style={{ color: '#52525b' }}>Booking</dt>
                <dd style={{ margin: 0 }}>{dispute.bookingId}</dd>
                <dt style={{ color: '#52525b' }}>Outcome</dt>
                <dd style={{ margin: 0 }}>
                  {dispute.resolution
                    ? `${outcomeLabel(dispute.resolution.outcome)}: ${dispute.resolution.summary}`
                    : 'Not resolved'}
                </dd>
              </dl>

              {resolvable ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  <label htmlFor={`outcome-${dispute.id}`}>Outcome</label>
                  <select
                    id={`outcome-${dispute.id}`}
                    value={outcomes[dispute.id] ?? 'no_action'}
                    onChange={(event) =>
                      setOutcomes((current) => ({
                        ...current,
                        [dispute.id]: event.target.value as DisputeOutcome,
                      }))
                    }
                  >
                    {OUTCOMES.map((outcome) => (
                      <option key={outcome} value={outcome}>
                        {outcomeLabel(outcome)}
                      </option>
                    ))}
                  </select>

                  <label htmlFor={`summary-${dispute.id}`}>Resolution summary</label>
                  <textarea
                    id={`summary-${dispute.id}`}
                    value={summaries[dispute.id] ?? ''}
                    maxLength={4000}
                    rows={3}
                    onChange={(event) =>
                      setSummaries((current) => ({ ...current, [dispute.id]: event.target.value }))
                    }
                  />

                  <button
                    type="button"
                    aria-busy={busyId === dispute.id}
                    disabled={busyId !== null}
                    onClick={() => void onResolve(dispute)}
                  >
                    {busyId === dispute.id ? 'Recording…' : 'Record resolution'}
                  </button>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
