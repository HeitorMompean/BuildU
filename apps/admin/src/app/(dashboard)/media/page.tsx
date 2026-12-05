import Link from 'next/link';

import { Page } from '../../../components/index';
import { MediaFilters } from '../../../components/media/MediaFilters';
import { MediaTable } from '../../../components/media/MediaTable';
import { listAdminMedia, type AdminMediaPage } from '../../../features/media/api';
import { mediaListHref, parseMediaListFilters, type MediaListFilters } from '../../../features/media/filters';
import type { SearchParams } from '../../../features/users/filters';
import { pageAccess } from '../../../features/users/shared/access';
import { errorCode } from '../../../features/users/shared/transport';
import { adminConfig } from '../../../server/config';

export const dynamic = 'force-dynamic';

export default async function MediaPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<React.JSX.Element> {
  const access = await pageAccess('media:read');
  if (!access.ok) {
    return (
      <Page title="Media" description="Uploaded media in quarantine or published state.">
        <p role="alert">Your admin account does not have the {access.permission} permission.</p>
      </Page>
    );
  }

  const filters: MediaListFilters = parseMediaListFilters(await searchParams);
  let result: AdminMediaPage | null = null;
  let error: string | null = null;
  try {
    result = await listAdminMedia(filters, {
      baseUrl: adminConfig.apiBaseUrl,
      token: access.session.accessToken,
    });
  } catch (failure) {
    error = errorCode(failure);
  }

  return (
    <Page
      title="Media"
      description="Quarantine and moderation queue. Object keys and permanent URLs are never shown here."
    >
      <MediaFilters filters={filters} />
      {error ? <p role="alert">Could not load media ({error}). Nothing was changed.</p> : null}
      {result ? (
        <>
          <MediaTable assets={result.items} />
          <nav aria-label="Media pages">
            {filters.cursor ? <Link href={mediaListHref(filters)}>First page</Link> : null}{' '}
            {result.nextCursor ? (
              <Link href={mediaListHref(filters, result.nextCursor)} rel="next">
                Next page
              </Link>
            ) : (
              <span>End of results.</span>
            )}
          </nav>
        </>
      ) : null}
    </Page>
  );
}
