import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';

import {
  formatMoney,
  quoteExpiryLabel,
  quoteHistoryLabel,
  quoteStatusLabel,
} from '../../../src/features/quotes/index.js';
import { useWorkerApis } from '../../../src/features/workers/connect.js';
import { useResource } from '../../../src/features/workers/use-resource.js';
import {
  ActionButton,
  Card,
  KeyValue,
  Loading,
  Notice,
  StatusPill,
  WorkerPage,
} from '../../../src/features/workers/ui.js';

export default function QuoteDetailScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { quotes } = useWorkerApis();

  const load = useCallback(() => {
    if (!id) return Promise.reject(new Error('missing quote id'));
    return quotes.get(id);
  }, [id, quotes]);

  const resource = useResource(load, [load]);

  if (resource.state.status === 'loading') {
    return (
      <WorkerPage title="Quote">
        <Loading label="Loading quote…" />
      </WorkerPage>
    );
  }
  if (resource.state.status === 'error') {
    return (
      <WorkerPage title="Quote">
        <Notice failure={resource.state.failure} />
        <ActionButton label="Try again" variant="secondary" onPress={resource.reload} />
      </WorkerPage>
    );
  }

  const quote = resource.state.data;
  const now = Date.now();

  return (
    <WorkerPage title="Your quote" subtitle={quoteHistoryLabel(quote)}>
      <Card>
        <StatusPill
          label={quoteStatusLabel(quote, now)}
          tone={quote.status === 'accepted' ? 'positive' : quote.status === 'rejected' ? 'danger' : 'neutral'}
        />
        <KeyValue label="Total" value={formatMoney(quote.total)} />
        <KeyValue label="Expiry" value={quoteExpiryLabel(quote.validUntil, now)} />
      </Card>

      {quote.message ? (
        <Card>
          <KeyValue label="Message" value={quote.message} />
        </Card>
      ) : null}

      {quote.lineItems.map((item) => (
        <Card key={item.id}>
          <KeyValue label={item.description} value={formatMoney(item.amount)} />
          <KeyValue label="Quantity × unit price" value={`${item.quantity} × ${formatMoney(item.unitPrice)}`} />
        </Card>
      ))}
    </WorkerPage>
  );
}
