import Link from 'next/link';

import { Page } from '../../../../components/index';
import { UserStatusForm } from '../../../../components/users/UserStatusForm';
import { getAdminUser, type AdminUser } from '../../../../features/users/api';
import { userStatusLabel } from '../../../../features/users/labels';
import type { SearchParams } from '../../../../features/users/filters';
import { pageAccess, sessionCan } from '../../../../features/users/shared/access';
import { formatUtc } from '../../../../features/users/shared/format';
import { noticeText } from '../../../../features/users/shared/notice';
import { errorCode } from '../../../../features/users/shared/transport';
import { adminConfig } from '../../../../server/config';
import { changeUserStatusAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function UserDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}): Promise<React.JSX.Element> {
  const access = await pageAccess('users:read');
  if (!access.ok) {
    return (
      <Page title="Account" description="Account detail.">
        <p role="alert">Your admin account does not have the {access.permission} permission.</p>
      </Page>
    );
  }

  const { id } = await params;
  const notice = noticeText((await searchParams)['notice']);
  let user: AdminUser | null = null;
  let error: string | null = null;
  try {
    user = await getAdminUser(id, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    error = errorCode(failure);
  }

  return (
    <Page title="Account" description="Identity details and account status.">
      <p>
        <Link href="/users">Back to users</Link>
      </p>
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">Could not load this account ({error}).</p> : null}
      {user ? (
        <>
          <dl>
            <dt>Name</dt>
            <dd>{user.displayName || 'Unnamed account'}</dd>
            <dt>Email</dt>
            <dd>{user.email}</dd>
            <dt>Status</dt>
            <dd>{userStatusLabel(user.status)}</dd>
            <dt>Roles</dt>
            <dd>{user.roles.join(', ') || '—'}</dd>
            <dt>Created</dt>
            <dd>{formatUtc(user.createdAt)}</dd>
            <dt>Last updated</dt>
            <dd>{formatUtc(user.updatedAt)}</dd>
            <dt>Version</dt>
            <dd>{user.version}</dd>
          </dl>
          {sessionCan(access.session, 'users:suspend') ? (
            <UserStatusForm user={user} action={changeUserStatusAction} />
          ) : (
            <p role="status">
              Your admin account can view accounts but not suspend or reinstate them.
            </p>
          )}
        </>
      ) : null}
    </Page>
  );
}
