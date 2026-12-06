// R07-C: read-only quote summary. The admin contract exposes only the summary
// fields (no line items, message, expiry or history), so the view states that
// explicitly instead of implying missing data.
import type { AdminQuote } from '../../features/quotes/api';
import { formatUtc } from '../../features/quotes/format';
import { isTerminalQuoteStatus, quoteStatusLabel } from '../../features/quotes/labels';
import { formatMinorUnits } from '../../features/quotes/money';

export function QuoteSummary({ quote }: { readonly quote: AdminQuote }): React.JSX.Element {
  return (
    <>
      <dl>
        <dt>Quote</dt>
        <dd>{quote.id}</dd>
        <dt>Job</dt>
        <dd>{quote.jobId}</dd>
        <dt>Worker</dt>
        <dd>{quote.workerId}</dd>
        <dt>Status</dt>
        <dd>
          {quoteStatusLabel(quote.status)}
          {isTerminalQuoteStatus(quote.status) ? ' — no longer selectable' : ''}
        </dd>
        <dt>Total</dt>
        <dd>{formatMinorUnits(quote.total.amountMinor, quote.total.currency)}</dd>
        <dt>Submitted</dt>
        <dd>{formatUtc(quote.submittedAt)}</dd>
        <dt>Created</dt>
        <dd>{formatUtc(quote.createdAt)}</dd>
        <dt>Version</dt>
        <dd>{quote.version}</dd>
      </dl>
      <p role="note">
        The admin quote contract returns summary fields only. Line items, the worker message, expiry and
        status history are not exposed by <code>/v1/admin/quotes</code>, so they are not shown here.
      </p>
    </>
  );
}
