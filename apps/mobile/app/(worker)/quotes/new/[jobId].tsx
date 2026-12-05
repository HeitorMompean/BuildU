import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import {
  DESCRIPTION_MAX,
  MAX_LINE_ITEMS,
  buildQuoteBody,
  formatMoney,
  priceLineItems,
  totalLabel,
  validityOptions,
  type LineItemDraft,
} from '../../../../src/features/quotes/index.js';
import { useWorkerApis } from '../../../../src/features/workers/connect.js';
import { classifyFailure, newIdempotencyKey, type SafeFailure } from '../../../../src/features/workers/transport.js';
import {
  ActionButton,
  Card,
  Field,
  InlineError,
  Notice,
  SectionTitle,
  WorkerPage,
} from '../../../../src/features/workers/ui.js';

const empty = (): LineItemDraft => ({ description: '', quantity: '1', unitPrice: '' });

export default function NewQuoteScreen(): React.JSX.Element {
  const { jobId, currency = 'GBP' } = useLocalSearchParams<{ jobId: string; currency?: string }>();
  const router = useRouter();
  const { quotes } = useWorkerApis();
  const validities = validityOptions(Date.now());

  const [items, setItems] = useState<readonly LineItemDraft[]>([empty()]);
  const [message, setMessage] = useState('');
  const [validityIndex, setValidityIndex] = useState(0);
  const [failure, setFailure] = useState<SafeFailure | null>(null);
  const [busy, setBusy] = useState(false);

  const priced = priceLineItems(items, currency);
  const selected = validities[validityIndex] ?? validities[0];

  const update = (index: number, patch: Partial<LineItemDraft>) => {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const submit = async () => {
    if (!jobId || !selected) return;
    if (!priced.ok) {
      setFailure({
        kind: 'validation',
        message: 'Check the highlighted line items.',
        retryable: false,
      });
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const quote = await quotes.submit(
        jobId,
        buildQuoteBody(priced.lines, selected.validUntil, message),
        newIdempotencyKey(),
      );
      router.replace(`/quotes/${quote.id}`);
    } catch (error) {
      // The draft is kept so a transient failure can be retried.
      setFailure(classifyFailure(error));
    } finally {
      setBusy(false);
    }
  };

  const errors = priced.ok ? {} : priced.errors;

  return (
    <WorkerPage title="Send a quote" subtitle="Amounts are exact; the server recomputes the total.">
      {failure ? <Notice failure={failure} /> : null}
      <SectionTitle>Line items</SectionTitle>
      {items.map((item, index) => (
        <Card key={index}>
          <Field
            label={`Line ${index + 1} description`}
            value={item.description}
            maxLength={DESCRIPTION_MAX}
            onChangeText={(description) => update(index, { description })}
            error={errors[`lineItems.${index}.description`]}
          />
          <Field
            label={`Line ${index + 1} quantity`}
            value={item.quantity}
            keyboardType="number-pad"
            onChangeText={(quantity) => update(index, { quantity })}
            error={errors[`lineItems.${index}.quantity`]}
          />
          <Field
            label={`Line ${index + 1} unit price (${currency})`}
            value={item.unitPrice}
            keyboardType="decimal-pad"
            placeholder="45.00"
            onChangeText={(unitPrice) => update(index, { unitPrice })}
            error={errors[`lineItems.${index}.unitPrice`]}
            hint={priced.ok ? formatMoney(priced.lines[index]?.amount ?? { amountMinor: '0', currency }) : undefined}
          />
          {items.length > 1 ? (
            <ActionButton
              label="Remove line"
              variant="secondary"
              onPress={() => setItems((current) => current.filter((_, i) => i !== index))}
            />
          ) : null}
        </Card>
      ))}
      <InlineError message={errors['lineItems']} />
      {items.length < MAX_LINE_ITEMS ? (
        <ActionButton label="Add line item" variant="secondary" onPress={() => setItems((c) => [...c, empty()])} />
      ) : null}

      <SectionTitle>Message</SectionTitle>
      <Field label="Message to the customer (optional)" value={message} multiline onChangeText={setMessage} />

      <SectionTitle>Valid for</SectionTitle>
      {validities.map((validity, index) => (
        <ActionButton
          key={validity.validUntil}
          label={validity.label}
          variant={index === validityIndex ? 'primary' : 'secondary'}
          onPress={() => setValidityIndex(index)}
        />
      ))}

      <Card>
        <SectionTitle>Total</SectionTitle>
        <Notice tone="info" failure={{ message: priced.ok ? totalLabel(priced.lines) : 'Complete the line items' }} />
      </Card>

      <ActionButton label="Send quote" busy={busy} disabled={!priced.ok} onPress={() => void submit()} />
    </WorkerPage>
  );
}
