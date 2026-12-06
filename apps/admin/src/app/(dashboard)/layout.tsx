import type { ReactNode } from 'react';
import Link from 'next/link';
import { requireSession } from '../../server/session';

export const dynamic = 'force-dynamic';

const NAV = [
  ['/users', 'Users'],
  ['/workers', 'Workers'],
  ['/jobs', 'Jobs'],
  ['/quotes', 'Quotes'],
  ['/media', 'Media'],
  ['/reviews', 'Reviews'],
  ['/disputes', 'Disputes'],
  ['/payments', 'Payments'],
  ['/payouts', 'Payouts'],
  ['/audit', 'Audit'],
] as const;

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}): Promise<React.JSX.Element> {
  const session = await requireSession();
  return (
    <>
      <header>
        <strong>Home Services Admin</strong>
        <nav aria-label="Admin sections">
          <ul>
            {NAV.map(([href, label]) => (
              <li key={href}>
                <Link href={href}>{label}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <p>
          Signed in as {session.email ?? session.sub}. <a href="/api/auth/sign-out">Sign out</a>
        </p>
      </header>
      <main>{children}</main>
    </>
  );
}
