import { requireAdminPermission } from '../../../server/session';
import { Page, ResourceTable } from '../../../components/index';

export const dynamic = 'force-dynamic';

export default async function AuditPage(): Promise<React.JSX.Element> {
  await requireAdminPermission('audit:read');
  return (
    <Page title="Audit" description="Administrative actions, newest first. Read-only.">
      <ResourceTable
        caption="Audit events"
        columns={['When', 'Actor', 'Action']}
        rows={[['Synthetic timestamp', 'Synthetic admin', 'user.viewed']]}
      />
    </Page>
  );
}
