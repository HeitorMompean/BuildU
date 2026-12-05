// R07-C: quote queue table. Amounts are rendered from the contract's minor
// units; the row link opens the read-only detail view.
import Link from 'next/link';

import type { AdminQuote } from '../../features/quotes/api';
import { formatUtc } from '../../features/quotes/format';
import { isTerminalQuoteStatus, quoteStatusLabel } from '../../features/quotes/labels';
import { formatMinorUnits } from '../../features/quotes/money';

export function QuotesTable({ quotes }: { readonly quotes: readonly AdminQuote[] }): React.JSX.Element {
  return (
    <table>
      <caption>Quotes</caption>
      <thead>
        <tr>
          <th scope="col">Quote</th>
          <th scope="col">Job</th>
          <th scope="col">Worker</th>
          <th scope="col">Status</th>
          <th scope="col">Total</th>
          <th scope="col">Submitted</th>
        </tr>
      </thead>
      <tbody>
        {quotes.length === 0 ? (
          <tr>
            <td colSpan={6}>No quotes match these filters.</td>
          </tr>
        ) : (
          quotes.map((quote) => (
            <tr key={quote.id}>
              <td>
                <Link href={`/quotes/${quote.id}`}>{quote.id}</Link>
              </td>
              <td>{quote.jobId}</td>
              <td>{quote.workerId}</td>
              <td>
                {quoteStatusLabel(quote.status)}
                {isTerminalQuoteStatus(quote.status) ? ' (closed)' : ''}
              </td>
              <td>{formatMinorUnits(quote.total.amountMinor, quote.total.currency)}</td>
              <td>{formatUtc(quote.submittedAt)}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
