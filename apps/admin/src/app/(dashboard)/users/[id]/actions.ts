'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { updateAdminUserStatus } from '../../../../features/users/api';
import { pageAccess } from '../../../../features/users/shared/access';
import { errorCode } from '../../../../features/users/shared/transport';
import { parseStatusChange } from '../../../../features/users/status';
import { adminConfig } from '../../../../server/config';

/**
 * Suspends or reinstates an account. Authorization is re-checked here rather
 * than inherited from the page that rendered the form: `users:suspend` is the
 * nearest local permission to the contract's `users:manage` (see the R05-C
 * report), and it is granted to the admin group only, so the check cannot
 * over-grant.
 */
export async function changeUserStatusAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const target = `/users/${encodeURIComponent(id)}`;

  const access = await pageAccess('users:suspend');
  if (!access.ok) redirect(`${target}?notice=FORBIDDEN`);

  const parsed = parseStatusChange(formData);
  if (!parsed.ok) redirect(`${target}?notice=${parsed.error}`);

  let notice = 'STATUS_UPDATED';
  try {
    await updateAdminUserStatus(id, parsed.input, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    notice = errorCode(failure);
  }

  revalidatePath(target);
  revalidatePath('/users');
  redirect(`${target}?notice=${notice}`);
}
