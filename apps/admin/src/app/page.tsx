import { redirect } from 'next/navigation';
import { getSession } from '../server/session';

export const dynamic = 'force-dynamic';

export default async function RootPage(): Promise<never> {
  const session = await getSession();
  redirect(session ? '/users' : '/sign-in');
}
