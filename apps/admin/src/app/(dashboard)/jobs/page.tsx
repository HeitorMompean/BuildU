import { requireAdminPermission } from '../../../server/session';
import { Page, ResourceTable } from '../../../components/index';

export const dynamic = 'force-dynamic';

export default async function JobsPage(): Promise<React.JSX.Element> {
  await requireAdminPermission('jobs:read');
  return (
    <Page title="Jobs" description="Job listings. Exact private locations are never shown here.">
      <ResourceTable
        caption="Jobs"
        columns={['Job', 'Status', 'Area']}
        rows={[['Synthetic job', 'open', 'Approximate area only']]}
      />
    </Page>
  );
}
