import Link from 'next/link';

import { GateNotice, Page } from '../../../../components/index';
import { getAdminJob, type AdminJob } from '../../../../features/jobs/api';
import { jobStatusLabel } from '../../../../features/jobs/labels';
import { formatApproximateArea } from '../../../../features/jobs/privacy';
import { pageAccess } from '../../../../features/users/shared/access';
import { formatUtc } from '../../../../features/users/shared/format';
import { errorCode } from '../../../../features/users/shared/transport';
import { adminConfig } from '../../../../server/config';

export const dynamic = 'force-dynamic';

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  const access = await pageAccess('jobs:read');
  if (!access.ok) {
    return (
      <Page title="Job" description="Job detail.">
        <p role="alert">Your admin account does not have the {access.permission} permission.</p>
      </Page>
    );
  }

  const { id } = await params;
  let job: AdminJob | null = null;
  let error: string | null = null;
  try {
    job = await getAdminJob(id, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    error = errorCode(failure);
  }

  return (
    <Page title="Job" description="Operational job detail. No customer address is exposed.">
      <p>
        <Link href="/jobs">Back to jobs</Link>
      </p>
      {error ? <p role="alert">Could not load this job ({error}).</p> : null}
      {job ? (
        <>
          <dl>
            <dt>Title</dt>
            <dd>{job.title}</dd>
            <dt>Status</dt>
            <dd>{jobStatusLabel(job.status)}</dd>
            <dt>Customer</dt>
            <dd>{job.customerId}</dd>
            <dt>Area</dt>
            <dd>{formatApproximateArea(job.area)}</dd>
            <dt>Desired start</dt>
            <dd>{formatUtc(job.schedule.startAt)}</dd>
            <dt>Desired end</dt>
            <dd>{formatUtc(job.schedule.endAt)}</dd>
            <dt>Flexibility</dt>
            <dd>{job.schedule.flexibility}</dd>
            <dt>Created</dt>
            <dd>{formatUtc(job.createdAt)}</dd>
            <dt>Version</dt>
            <dd>{job.version}</dd>
          </dl>
          <GateNotice>
            Admin job moderation (editing or cancelling on a customer&apos;s behalf) has no API
            contract yet, so this page is read-only by design.
          </GateNotice>
        </>
      ) : null}
    </Page>
  );
}
