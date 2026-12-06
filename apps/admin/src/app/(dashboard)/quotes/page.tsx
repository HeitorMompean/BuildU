import Link from 'next/link';

import { Page } from '../../../components/index';
import { QuoteFilters } from '../../../components/quotes/QuoteFilters';
import { QuotesTable } from '../../../components/quotes/QuotesTable';
import { listAdminQuotes, type AdminQuotePage } from '../../../features/quotes/api';
import { parseQuoteListFilters, quoteListHref, type QuoteListFilters } from '../../../features/quotes/filters';
import type { SearchParams } from '../../../features/users/filters';
import { pageAccess } from '../../../features/users/shared/access';
import { errorCode } from '../../../features/users/shared/transport';
import { adminConfig } from '../../../server/config';

export const dynamic = 'force-dynamic';

export default async function QuotesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<React.JSX.Element> {
  const access = await pageAccess('quotes:read');
  if (!access.ok) {
    return (
      <Page title="Quotes" description="Worker quotes and their state.">
        <p role="alert">Your admin account does not have the {access.permission} permission.</p>
      </Page>
    );
  }

  const filters: QuoteListFilters = parseQuoteListFilters(await searchParams);
  let result: AdminQuotePage | null = null;
  let error: string | null = null;
  try {
    result = await listAdminQuotes(filters, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    error = errorCode(failure);
  }

  return (
    <Page title="Quotes" description="Worker quotes and their state. Amounts are shown in exact minor units.">
      <QuoteFilters filters={filters} />
      {error ? <p role="alert">Could not load quotes ({error}). Nothing was changed.</p> : null}
      {result ? (
        <>
          <QuotesTable quotes={result.items} />
          <nav aria-label="Quote pages">
            {filters.cursor ? <Link href={quoteListHref(filters)}>First page</Link> : null}{' '}
            {result.nextCursor ? (
              <Link href={quoteListHref(filters, result.nextCursor)} rel="next">
                Next page
              </Link>
            ) : (
              <span>End of results.</span>
            )}
          </nav>
        </>
      ) : null}
    </Page>
  );
}
