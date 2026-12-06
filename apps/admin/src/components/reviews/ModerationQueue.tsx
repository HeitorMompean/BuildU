'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  AdminReviewApiError,
  applyModeration,
  createAdminReviewsClient,
  filterReviews,
  formatAdminDate,
  moderationAction,
  moderationInput,
  reviewErrorMessage,
  type AdminReview,
  type ReviewFilter,
} from '../../features/reviews/index';

/**
 * Review moderation queue (R09-C).
 *
 * Hidden reviews are the default work queue. Every decision requires a reason
 * and sends the version the queue rendered, so a review changed on another
 * screen is a 409 that reloads instead of silently overwriting.
 */
export function ModerationQueue(): React.JSX.Element {
  const client = useMemo(() => createAdminReviewsClient(), []);
  const [items, setItems] = useState<readonly AdminReview[]>([]);
  const [filter, setFilter] = useState<ReviewFilter>('hidden');
  const [reasons, setReasons] = useState<Record<string, string>>({});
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
      setError(reviewErrorMessage(caught instanceof AdminReviewApiError ? caught.code : null));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const onDecide = async (review: AdminReview): Promise<void> => {
    const action = moderationAction(review.visibility);
    const input = moderationInput(review, action.decision, reasons[review.id] ?? '');
    if (!input.ok) {
      setError(input.message);
      return;
    }
    setBusyId(review.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await client.moderate(review.id, input.value);
      setItems((current) => applyModeration(current, updated));
      setReasons((current) => {
        const next = { ...current };
        delete next[review.id];
        return next;
      });
      setNotice(updated.visibility === 'hidden' ? 'Review hidden.' : 'Review restored.');
    } catch (caught) {
      const code = caught instanceof AdminReviewApiError ? caught.code : null;
      setError(reviewErrorMessage(code));
      if (code === 'STALE_VERSION') await load();
    } finally {
      setBusyId(null);
    }
  };

  const visible = filterReviews(items, filter);

  return (
    <section aria-labelledby="review-queue-heading" style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <h2 id="review-queue-heading" style={{ fontSize: 20, margin: 0 }}>
          Moderation queue
        </h2>
        <button type="button" onClick={() => void load()} disabled={loading}>
          {loading ? 'Loading…' : 'Reload'}
        </button>
        {(['hidden', 'visible', 'all'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {value === 'hidden' ? 'Hidden' : value === 'visible' ? 'Visible' : 'All'}
          </button>
        ))}
      </div>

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

      {!loading && visible.length === 0 ? (
        <p>No reviews match this filter.</p>
      ) : null}

      {visible.length > 0 ? (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <caption style={{ textAlign: 'left', paddingBottom: 8 }}>
            {visible.length} review{visible.length === 1 ? '' : 's'}
          </caption>
          <thead>
            <tr>
              <th scope="col" style={cell}>Rating</th>
              <th scope="col" style={cell}>Review</th>
              <th scope="col" style={cell}>Booking</th>
              <th scope="col" style={cell}>Visibility</th>
              <th scope="col" style={cell}>Reason and decision</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((review) => {
              const action = moderationAction(review.visibility);
              return (
                <tr key={review.id}>
                  <td style={cell}>{review.rating}/5</td>
                  <td style={cell}>
                    <strong>{review.reviewerDisplayName ?? 'Unnamed reviewer'}</strong>
                    <div style={muted}>{review.comment ?? 'No comment'}</div>
                    <div style={muted}>{formatAdminDate(review.createdAt)}</div>
                  </td>
                  <td style={cell}>{review.bookingId}</td>
                  <td style={cell}>
                    <span aria-label={`Visibility: ${review.visibility}`}>
                      {review.visibility === 'hidden' ? 'Hidden' : 'Visible'}
                    </span>
                  </td>
                  <td style={cell}>
                    <label htmlFor={`reason-${review.id}`} style={muted}>
                      Reason
                    </label>
                    <input
                      id={`reason-${review.id}`}
                      value={reasons[review.id] ?? ''}
                      maxLength={500}
                      onChange={(event) =>
                        setReasons((current) => ({ ...current, [review.id]: event.target.value }))
                      }
                      style={{ display: 'block', width: '100%', marginBottom: 8 }}
                    />
                    <button
                      type="button"
                      aria-busy={busyId === review.id}
                      disabled={busyId !== null}
                      onClick={() => void onDecide(review)}
                    >
                      {busyId === review.id ? 'Saving…' : action.label}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}

const cell: React.CSSProperties = { borderBottom: '1px solid #e4e4e7', padding: 8, verticalAlign: 'top' };
const muted: React.CSSProperties = { color: '#52525b', fontSize: 13 };
