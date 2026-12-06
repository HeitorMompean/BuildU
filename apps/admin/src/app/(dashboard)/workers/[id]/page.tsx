import Link from 'next/link';

import { GateNotice, Page } from '../../../../components/index';
import { WorkerVerificationForm } from '../../../../components/workers/WorkerVerificationForm';
import { getAdminWorker, type AdminWorker } from '../../../../features/workers/api';
import { verificationStatusLabel } from '../../../../features/workers/labels';
import type { SearchParams } from '../../../../features/users/filters';
import { pageAccess, sessionCan } from '../../../../features/users/shared/access';
import { formatUtc } from '../../../../features/users/shared/format';
import { noticeText } from '../../../../features/users/shared/notice';
import { errorCode } from '../../../../features/users/shared/transport';
import { adminConfig } from '../../../../server/config';
import { decideVerificationAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function WorkerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}): Promise<React.JSX.Element> {
  const access = await pageAccess('workers:read');
  if (!access.ok) {
    return (
      <Page title="Worker" description="Worker verification detail.">
        <p role="alert">Your admin account does not have the {access.permission} permission.</p>
      </Page>
    );
  }

  const { id } = await params;
  const notice = noticeText((await searchParams)['notice']);
  let worker: AdminWorker | null = null;
  let error: string | null = null;
  try {
    worker = await getAdminWorker(id, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    error = errorCode(failure);
  }

  return (
    <Page title="Worker" description="Verification state and decision history entry point.">
      <p>
        <Link href="/workers">Back to workers</Link>
      </p>
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">Could not load this worker ({error}).</p> : null}
      {worker ? (
        <>
          <dl>
            <dt>Name</dt>
            <dd>{worker.displayName || 'Unnamed worker'}</dd>
            <dt>Account</dt>
            <dd>{worker.userId}</dd>
            <dt>Verification</dt>
            <dd>{verificationStatusLabel(worker.verificationStatus)}</dd>
            <dt>Ratings</dt>
            <dd>{worker.ratingCount}</dd>
            <dt>Created</dt>
            <dd>{formatUtc(worker.createdAt)}</dd>
            <dt>Version</dt>
            <dd>{worker.version}</dd>
          </dl>
          {sessionCan(access.session, 'workers:verify') ? (
            <WorkerVerificationForm worker={worker} action={decideVerificationAction} />
          ) : (
            <GateNotice>
              Your admin account can view workers but not record verification decisions.
            </GateNotice>
          )}
        </>
      ) : null}
    </Page>
  );
}
