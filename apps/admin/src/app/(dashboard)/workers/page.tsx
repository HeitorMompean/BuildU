import Link from 'next/link';

import { Page } from '../../../components/index';
import { WorkerFilters } from '../../../components/workers/WorkerFilters';
import { WorkersTable } from '../../../components/workers/WorkersTable';
import { listAdminWorkers, type AdminWorkerPage } from '../../../features/workers/api';
import {
  parseWorkerListFilters,
  workerListHref,
  type WorkerListFilters,
} from '../../../features/workers/filters';
import { pageAccess } from '../../../features/users/shared/access';
import { errorCode } from '../../../features/users/shared/transport';
import type { SearchParams } from '../../../features/users/filters';
import { adminConfig } from '../../../server/config';

export const dynamic = 'force-dynamic';

export default async function WorkersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<React.JSX.Element> {
  const access = await pageAccess('workers:read');
  if (!access.ok) {
    return (
      <Page title="Workers" description="Worker profiles and verification.">
        <p role="alert">Your admin account does not have the {access.permission} permission.</p>
      </Page>
    );
  }

  const filters: WorkerListFilters = parseWorkerListFilters(await searchParams);
  let result: AdminWorkerPage | null = null;
  let error: string | null = null;
  try {
    result = await listAdminWorkers(filters, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    error = errorCode(failure);
  }

  return (
    <Page
      title="Workers"
      description="Worker profiles and verification state. Decisions are recorded in the audit log."
    >
      <WorkerFilters filters={filters} />
      {error ? (
        <p role="alert">Could not load workers ({error}). Nothing was changed.</p>
      ) : null}
      {result ? (
        <>
          <WorkersTable workers={result.items} />
          <nav aria-label="Worker pages">
            {filters.cursor ? <Link href={workerListHref(filters)}>First page</Link> : null}{' '}
            {result.nextCursor ? (
              <Link href={workerListHref(filters, result.nextCursor)} rel="next">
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
