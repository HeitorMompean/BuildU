import { requireAdminPermission } from '../../../server/session';
import { GateNotice, Page } from '../../../components/index';

export const dynamic = 'force-dynamic';

export default async function PayoutsPage(): Promise<React.JSX.Element> {
  await requireAdminPermission('payouts:read');
  return (
    <Page title="Payouts" description="Worker payout records.">
      <GateNotice>
        Payouts are never automated and are unavailable until the payment provider is approved.
      </GateNotice>
    </Page>
  );
}
