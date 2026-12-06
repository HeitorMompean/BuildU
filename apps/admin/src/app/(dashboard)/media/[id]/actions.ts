'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { moderateMedia } from '../../../../features/media/api';
import { moderationIdempotencyKey, parseModeration } from '../../../../features/media/moderation';
import { pageAccess } from '../../../../features/users/shared/access';
import { errorCode } from '../../../../features/users/shared/transport';
import { adminConfig } from '../../../../server/config';

/**
 * Records a moderation decision. The permission check is repeated here rather
 * than inherited from the page, the version guard makes a duplicated submit a
 * conflict instead of a second decision, and the idempotency key makes a
 * transport-level retry replay the stored response.
 */
export async function moderateMediaAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const target = `/media/${encodeURIComponent(id)}`;

  const access = await pageAccess('media:remove');
  if (!access.ok) redirect(`${target}?notice=FORBIDDEN`);

  const parsed = parseModeration(formData);
  if (!parsed.ok) redirect(`${target}?notice=${parsed.error}`);

  let notice = 'MODERATION_RECORDED';
  try {
    await moderateMedia(id, parsed.input, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
      idempotencyKey: moderationIdempotencyKey(id, parsed.input),
    });
  } catch (failure) {
    notice = errorCode(failure);
  }

  revalidatePath(target);
  revalidatePath('/media');
  redirect(`${target}?notice=${notice}`);
}
