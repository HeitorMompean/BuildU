import Link from 'next/link';

import { GateNotice, Page } from '../../../../components/index';
import { MediaModerationForm } from '../../../../components/media/MediaModerationForm';
import { MediaPreview } from '../../../../components/media/MediaPreview';
import { listAdminMedia, type MediaAsset } from '../../../../features/media/api';
import { isMediaId } from '../../../../features/media/filters';
import { formatBytes, formatUtc, shortChecksum } from '../../../../features/media/format';
import { mediaPurposeLabel, mediaStatusLabel } from '../../../../features/media/labels';
import { mediaNoticeText } from '../../../../features/media/notices';
import type { SearchParams } from '../../../../features/users/filters';
import { pageAccess, sessionCan } from '../../../../features/users/shared/access';
import { errorCode } from '../../../../features/users/shared/transport';
import { adminConfig } from '../../../../server/config';
import { moderateMediaAction } from './actions';

export const dynamic = 'force-dynamic';

/**
 * The contract has no admin single-asset route and the queue filter accepts
 * only status/purpose, so the detail view scans the queue (100 per page, at
 * most 5 pages). This is bounded on purpose; a real get-by-id route is a
 * reported contract blocker, not something to work around by calling storage.
 */
const DETAIL_SCAN_PAGES = 5;
const DETAIL_SCAN_LIMIT = 100;

async function loadAsset(id: string, token: string): Promise<MediaAsset | null> {
  let cursor: string | undefined;
  for (let page = 0; page < DETAIL_SCAN_PAGES; page += 1) {
    const result = await listAdminMedia(
      { limit: DETAIL_SCAN_LIMIT, ...(cursor ? { cursor } : {}) },
      { baseUrl: adminConfig.apiBaseUrl, token },
    );
    const match = result.items.find((asset) => asset.id === id);
    if (match) return match;
    if (!result.nextCursor) return null;
    cursor = result.nextCursor;
  }
  return null;
}

export default async function MediaDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}): Promise<React.JSX.Element> {
  const access = await pageAccess('media:read');
  if (!access.ok) {
    return (
      <Page title="Media asset" description="Media detail and moderation.">
        <p role="alert">Your admin account does not have the {access.permission} permission.</p>
      </Page>
    );
  }

  const { id } = await params;
  const notice = mediaNoticeText((await searchParams)['notice']);
  let asset: MediaAsset | null = null;
  let error: string | null = null;
  if (!isMediaId(id)) {
    error = 'INVALID_ID';
  } else {
    try {
      asset = await loadAsset(id, access.session.accessToken);
      if (!asset) error = 'NOT_FOUND';
    } catch (failure) {
      error = errorCode(failure);
    }
  }

  return (
    <Page title="Media asset" description="Metadata, preview eligibility and moderation.">
      <p>
        <Link href="/media">Back to media</Link>
      </p>
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">Could not load this asset ({error}).</p> : null}
      {asset ? (
        <>
          <dl>
            <dt>Asset</dt>
            <dd>{asset.id}</dd>
            <dt>Owner</dt>
            <dd>{asset.ownerId}</dd>
            <dt>Purpose</dt>
            <dd>{mediaPurposeLabel(asset.purpose)}</dd>
            <dt>Status</dt>
            <dd>{mediaStatusLabel(asset.status)}</dd>
            <dt>Content type</dt>
            <dd>{asset.contentType}</dd>
            <dt>Size</dt>
            <dd>{formatBytes(asset.byteSize)}</dd>
            <dt>Checksum</dt>
            <dd>{shortChecksum(asset.checksumSha256)}</dd>
            <dt>Ready</dt>
            <dd>{formatUtc(asset.readyAt)}</dd>
            <dt>Created</dt>
            <dd>{formatUtc(asset.createdAt)}</dd>
            <dt>Version</dt>
            <dd>{asset.version}</dd>
          </dl>

          <MediaPreview asset={asset} link={null} now={new Date()} />

          {sessionCan(access.session, 'media:remove') ? (
            <MediaModerationForm asset={asset} action={moderateMediaAction} />
          ) : (
            <GateNotice>
              Your admin account can view media but not record moderation decisions.
            </GateNotice>
          )}
        </>
      ) : null}
    </Page>
  );
}
