import Link from 'next/link';

import { Page } from '../../../components/index';
import { JobFilters } from '../../../components/jobs/JobFilters';
import { JobsTable } from '../../../components/jobs/JobsTable';
import { listAdminJobs, type AdminJobPage } from '../../../features/jobs/api';
import { jobListHref, parseJobListFilters, type JobListFilters } from '../../../features/jobs/filters';
import type { SearchParams } from '../../../features/users/filters';
import { pageAccess } from '../../../features/users/shared/access';
import { errorCode } from '../../../features/users/shared/transport';
import { adminConfig } from '../../../server/config';

export const dynamic = 'force-dynamic';

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<React.JSX.Element> {
  const access = await pageAccess('jobs:read');
  if (!access.ok) {
    return (
      <Page title="Jobs" description="Job listings.">
        <p role="alert">Your admin account does not have the {access.permission} permission.</p>
      </Page>
    );
  }

  const filters: JobListFilters = parseJobListFilters(await searchParams);
  let result: AdminJobPage | null = null;
  let error: string | null = null;
  try {
    result = await listAdminJobs(filters, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    error = errorCode(failure);
  }

  return (
    <Page
      title="Jobs"
      description="Job listings. Areas are approximate; exact customer addresses are never shown here."
    >
      <JobFilters filters={filters} />
      {error ? <p role="alert">Could not load jobs ({error}). Nothing was changed.</p> : null}
      {result ? (
        <>
          <JobsTable jobs={result.items} />
          <nav aria-label="Job pages">
            {filters.cursor ? <Link href={jobListHref(filters)}>First page</Link> : null}{' '}
            {result.nextCursor ? (
              <Link href={jobListHref(filters, result.nextCursor)} rel="next">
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
