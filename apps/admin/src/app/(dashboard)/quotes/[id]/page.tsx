import Link from 'next/link';

import { Page } from '../../../../components/index';
import { QuoteSummary } from '../../../../components/quotes/QuoteSummary';
import { getAdminQuote, type AdminQuote } from '../../../../features/quotes/api';
import { pageAccess } from '../../../../features/users/shared/access';
import { errorCode } from '../../../../features/users/shared/transport';
import { adminConfig } from '../../../../server/config';

export const dynamic = 'force-dynamic';

export default async function QuoteDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  const access = await pageAccess('quotes:read');
  if (!access.ok) {
    return (
      <Page title="Quote" description="Quote detail.">
        <p role="alert">Your admin account does not have the {access.permission} permission.</p>
      </Page>
    );
  }

  const { id } = await params;
  let quote: AdminQuote | null = null;
  let error: string | null = null;
  try {
    quote = await getAdminQuote(id, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    error = errorCode(failure);
  }

  return (
    <Page title="Quote" description="Read-only quote detail for operations.">
      <p>
        <Link href="/quotes">Back to quotes</Link>
      </p>
      {error ? <p role="alert">Could not load this quote ({error}).</p> : null}
      {quote ? <QuoteSummary quote={quote} /> : null}
    </Page>
  );
}
