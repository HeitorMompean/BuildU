// R07-C: preview eligibility for admin media.
//
// A preview is only rendered for a ready asset and a short-lived, absolute
// http(s) link that has not expired. Quarantined or rejected bytes are never
// fetched, and a media object URL is never treated as a permanent public
// asset. The admin API exposes no admin-scoped download route today (the
// participant route is ownership-checked), so callers pass `null` and the UI
// explains why nothing is shown.

export type PreviewDenial = 'NOT_READY' | 'NO_LINK' | 'LINK_EXPIRED';

export type PreviewState =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly reason: PreviewDenial };

export interface PreviewLink {
  readonly url: string;
  readonly expiresAt: string;
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function previewState(
  asset: { readonly status: string },
  link: PreviewLink | null,
  now: Date,
): PreviewState {
  if (asset.status !== 'ready') return { ok: false, reason: 'NOT_READY' };
  if (!link || !isHttpUrl(link.url)) return { ok: false, reason: 'NO_LINK' };

  const expiresAt = new Date(link.expiresAt);
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: 'LINK_EXPIRED' };
  }
  return { ok: true, url: link.url };
}

export const PREVIEW_DENIAL_TEXT: Readonly<Record<PreviewDenial, string>> = {
  NOT_READY: 'This asset is not ready, so its bytes cannot be previewed.',
  NO_LINK:
    'No authorized admin preview route exists for this asset. The participant download route is ownership-checked and is not used here.',
  LINK_EXPIRED: 'The preview link expired. Request a new one; media URLs are never permanent.',
};
