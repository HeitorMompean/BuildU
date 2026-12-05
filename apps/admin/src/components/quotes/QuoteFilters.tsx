// R07-C: quote list filter form (a plain GET form, no client state).
import Link from 'next/link';

import { QUOTE_STATUSES, type QuoteListFilters } from '../../features/quotes/filters';
import { quoteStatusLabel } from '../../features/quotes/labels';

export function QuoteFilters({ filters }: { readonly filters: QuoteListFilters }): React.JSX.Element {
  return (
    <form method="get" action="/quotes" aria-label="Quote filters">
      <label htmlFor="quote-status">Status</label>{' '}
      <select id="quote-status" name="status" defaultValue={filters.status ?? ''}>
        <option value="">All statuses</option>
        {QUOTE_STATUSES.map((status) => (
          <option key={status} value={status}>
            {quoteStatusLabel(status)}
          </option>
        ))}
      </select>{' '}
      <label htmlFor="quote-job">Job id</label>{' '}
      <input
        id="quote-job"
        name="jobId"
        type="text"
        inputMode="text"
        maxLength={36}
        defaultValue={filters.jobId ?? ''}
        placeholder="00000000-0000-4000-8000-000000000000"
      />{' '}
      <button type="submit">Apply filters</button>{' '}
      <Link href="/quotes">Clear</Link>
    </form>
  );
}
