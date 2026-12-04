import { requireAdminPermission } from '../../../server/session';
import { GateNotice, Page, ResourceTable } from '../../../components/index';

export const dynamic = 'force-dynamic';

export default async function PaymentsPage(): Promise<React.JSX.Element> {
  await requireAdminPermission('payments:read');
  return (
    <Page title="Payments" description="Payment intents. Read-only in this shell.">
      <GateNotice>
        Payment provider integration is gated on the Wix spike and a recorded WIX_OK.
      </GateNotice>
      <ResourceTable
        caption="Payment intents"
        columns={['Intent', 'State']}
        rows={[['Synthetic intent', 'pending']]}
      />
    </Page>
  );
}
