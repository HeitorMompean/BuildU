import { redirect } from 'next/navigation';
import { getSession } from '../../../server/session';
import { identityConfigured, adminConfig } from '../../../server/config';

export const dynamic = 'force-dynamic';

export default async function SignInPage(): Promise<React.JSX.Element> {
  const session = await getSession();
  if (session) redirect('/users');

  const configured = identityConfigured(adminConfig);
  return (
    <main>
      <h1>Admin sign-in</h1>
      <p>Use your administrator account. Multi-factor authentication is required.</p>
      {configured ? (
        <p>
          <a href="/api/auth/sign-in">Continue to sign in</a>
        </p>
      ) : (
        <p role="alert">
          Sign-in is not configured for this deployment. Contact the platform owner.
        </p>
      )}
      <p>Self sign-up is not available. Accounts are created by the platform owner.</p>
    </main>
  );
}
