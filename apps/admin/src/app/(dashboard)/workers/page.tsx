import { requireAdminPermission } from '../../../server/session';
import { Page, ResourceTable } from '../../../components/index';

export const dynamic = 'force-dynamic';

export default async function WorkersPage(): Promise<React.JSX.Element> {
  await requireAdminPermission('workers:read');
  return (
    <Page title="Workers" description="Worker profiles and verification state.">
      <ResourceTable
        caption="Worker verification"
        columns={['Worker', 'Verification']}
        rows={[['Synthetic worker', 'unverified']]}
      />
    </Page>
  );
}
