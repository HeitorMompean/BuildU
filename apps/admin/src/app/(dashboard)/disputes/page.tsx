import { requireAdminPermission } from '../../../server/session';
import { Page, ResourceTable } from '../../../components/index';

export const dynamic = 'force-dynamic';

export default async function DisputesPage(): Promise<React.JSX.Element> {
  await requireAdminPermission('disputes:read');
  return (
    <Page title="Disputes" description="Open and resolved booking disputes.">
      <ResourceTable
        caption="Disputes"
        columns={['Dispute', 'Booking', 'State']}
        rows={[['Synthetic dispute', 'Synthetic booking', 'open']]}
      />
    </Page>
  );
}
