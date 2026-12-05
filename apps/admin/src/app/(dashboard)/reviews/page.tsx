import { requireAdminPermission } from '../../../server/session';
import { Page, ResourceTable } from '../../../components/index';

export const dynamic = 'force-dynamic';

export default async function ReviewsPage(): Promise<React.JSX.Element> {
  await requireAdminPermission('reviews:read');
  return (
    <Page title="Reviews" description="Published and flagged reviews.">
      <ResourceTable
        caption="Reviews"
        columns={['Review', 'Rating', 'State']}
        rows={[['Synthetic review', '5', 'published']]}
      />
    </Page>
  );
}
