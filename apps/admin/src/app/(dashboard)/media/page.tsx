import { requireAdminPermission } from '../../../server/session';
import { Page, ResourceTable } from '../../../components/index';

export const dynamic = 'force-dynamic';

export default async function MediaPage(): Promise<React.JSX.Element> {
  await requireAdminPermission('media:read');
  return (
    <Page title="Media" description="Uploaded media in quarantine or published state.">
      <ResourceTable
        caption="Media"
        columns={['Asset', 'State']}
        rows={[['Synthetic asset', 'quarantined']]}
      />
    </Page>
  );
}
