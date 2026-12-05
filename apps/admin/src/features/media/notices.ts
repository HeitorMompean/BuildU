// R07-C: fixed human messages for the stable codes the media action and
// loader can produce. Upstream text is never interpolated into these.
import { noticeText as sharedNoticeText } from '../users/shared/notice';

const MEDIA_NOTICES: Readonly<Record<string, string>> = {
  MODERATION_RECORDED: 'The moderation decision was recorded.',
  INVALID_DECISION: 'Choose approve or reject.',
  INVALID_REASON: 'Enter a reason of 3 to 500 characters.',
  INVALID_VERSION: 'This page is out of date. Reload it and try again.',
  INVALID_ID: 'That media id is not valid.',
};

export function mediaNoticeText(code: string | string[] | undefined): string | null {
  const value = Array.isArray(code) ? code[0] : code;
  if (!value) return null;
  return MEDIA_NOTICES[value] ?? sharedNoticeText(value);
}
