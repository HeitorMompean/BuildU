import { requireAdminPermission } from '../../../server/session';
import { Page, ResourceTable } from '../../../components/index';

export const dynamic = 'force-dynamic';

export default async function UsersPage(): Promise<React.JSX.Element> {
  await requireAdminPermission('users:read');
  return (
    <Page title="Users" description="Customer and worker accounts (synthetic data in this shell).">
      <ResourceTable
        caption="Accounts"
        columns={['Account', 'Role', 'Status']}
        rows={[['Synthetic customer', 'customer', 'active']]}
      />
    </Page>
  );
}
