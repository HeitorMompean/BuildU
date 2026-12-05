'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { decideWorkerVerification } from '../../../../features/workers/api';
import { parseVerificationDecision } from '../../../../features/workers/verification';
import { pageAccess } from '../../../../features/users/shared/access';
import { errorCode } from '../../../../features/users/shared/transport';
import { adminConfig } from '../../../../server/config';

/**
 * Records a verification decision. The permission check is repeated here, not
 * inherited from the page, and the version guard makes a duplicated submit a
 * conflict instead of a second decision.
 */
export async function decideVerificationAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const target = `/workers/${encodeURIComponent(id)}`;

  const access = await pageAccess('workers:verify');
  if (!access.ok) redirect(`${target}?notice=FORBIDDEN`);

  const parsed = parseVerificationDecision(formData);
  if (!parsed.ok) redirect(`${target}?notice=${parsed.error}`);

  let notice = 'VERIFICATION_RECORDED';
  try {
    await decideWorkerVerification(id, parsed.input, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    notice = errorCode(failure);
  }

  revalidatePath(target);
  revalidatePath('/workers');
  redirect(`${target}?notice=${notice}`);
}
