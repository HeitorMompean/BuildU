import Link from 'next/link';

import { Page } from '../../../components/index';
import { UserFilters } from '../../../components/users/UserFilters';
import { UsersTable } from '../../../components/users/UsersTable';
import { listAdminUsers, type AdminUserPage } from '../../../features/users/api';
import {
  parseUserListFilters,
  userListHref,
  type SearchParams,
} from '../../../features/users/filters';
import { pageAccess } from '../../../features/users/shared/access';
import { errorCode } from '../../../features/users/shared/transport';
import { adminConfig } from '../../../server/config';

export const dynamic = 'force-dynamic';

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<React.JSX.Element> {
  const access = await pageAccess('users:read');
  if (!access.ok) {
    return (
      <Page title="Users" description="Customer and worker accounts.">
        <p role="alert">Your admin account does not have the {access.permission} permission.</p>
      </Page>
    );
  }

  const filters = parseUserListFilters(await searchParams);
  let result: AdminUserPage | null = null;
  let error: string | null = null;
  try {
    result = await listAdminUsers(filters, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    error = errorCode(failure);
  }

  return (
    <Page title="Users" description="Customer and worker accounts. Filters are server-validated.">
      <UserFilters filters={filters} />
      {error ? (
        <p role="alert">Could not load accounts ({error}). Nothing was changed.</p>
      ) : null}
      {result ? (
        <>
          <UsersTable users={result.items} />
          <nav aria-label="Account pages">
            {filters.cursor ? <Link href={userListHref(filters)}>First page</Link> : null}{' '}
            {result.nextCursor ? (
              <Link href={userListHref(filters, result.nextCursor)} rel="next">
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
