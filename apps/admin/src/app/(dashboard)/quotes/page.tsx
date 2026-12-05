import { requireAdminPermission } from '../../../server/session';
import { Page, ResourceTable } from '../../../components/index';

export const dynamic = 'force-dynamic';

export default async function QuotesPage(): Promise<React.JSX.Element> {
  await requireAdminPermission('quotes:read');
  return (
    <Page title="Quotes" description="Worker quotes and their state.">
      <ResourceTable
        caption="Quotes"
        columns={['Quote', 'Job', 'State']}
        rows={[['Synthetic quote', 'Synthetic job', 'submitted']]}
      />
    </Page>
  );
}
