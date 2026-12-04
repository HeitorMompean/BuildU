import { requireAdminPermission } from '../../../../server/session';
import { GateNotice, Page } from '../../../../components/index';

export const dynamic = 'force-dynamic';

export default async function PaymentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  await requireAdminPermission('payments:read');
  const { id } = await params;
  return (
    <Page title="Payment intent" description="Provider-neutral payment intent detail.">
      <GateNotice>
        Payment operations are unavailable until the provider is approved. Identifier: {id}.
      </GateNotice>
      <p>No refund, capture, or payout action is exposed here.</p>
    </Page>
  );
}
