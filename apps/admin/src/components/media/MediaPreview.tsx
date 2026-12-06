// R07-C: renders a preview only when the asset is ready and the link is a
// live, absolute http(s) URL. Every other case is an explicit refusal.
import type { MediaAsset } from '../../features/media/api';
import { PREVIEW_DENIAL_TEXT, previewState, type PreviewLink } from '../../features/media/preview';

export function MediaPreview({
  asset,
  link,
  now,
}: {
  readonly asset: MediaAsset;
  readonly link: PreviewLink | null;
  readonly now: Date;
}): React.JSX.Element {
  const state = previewState(asset, link, now);
  if (!state.ok) {
    return (
      <p role="note">
        Preview unavailable: {PREVIEW_DENIAL_TEXT[state.reason]}
      </p>
    );
  }

  return (
    <figure>
      {/* The URL is short-lived and same-asset; no referrer or permanent cache. */}
      <img src={state.url} alt={`Preview of ${asset.purpose} asset`} referrerPolicy="no-referrer" />
      <figcaption>Short-lived preview link. It is never stored as a permanent asset URL.</figcaption>
    </figure>
  );
}
