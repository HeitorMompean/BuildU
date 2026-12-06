// R07-C: media queue filter form (plain GET form, no client state).
import Link from 'next/link';

import {
  MEDIA_PURPOSES,
  MEDIA_STATUSES,
  type MediaListFilters,
} from '../../features/media/filters';
import { mediaPurposeLabel, mediaStatusLabel } from '../../features/media/labels';

export function MediaFilters({ filters }: { readonly filters: MediaListFilters }): React.JSX.Element {
  return (
    <form method="get" action="/media" aria-label="Media filters">
      <label htmlFor="media-status">Status</label>{' '}
      <select id="media-status" name="status" defaultValue={filters.status ?? ''}>
        <option value="">All statuses</option>
        {MEDIA_STATUSES.map((status) => (
          <option key={status} value={status}>
            {mediaStatusLabel(status)}
          </option>
        ))}
      </select>{' '}
      <label htmlFor="media-purpose">Purpose</label>{' '}
      <select id="media-purpose" name="purpose" defaultValue={filters.purpose ?? ''}>
        <option value="">All purposes</option>
        {MEDIA_PURPOSES.map((purpose) => (
          <option key={purpose} value={purpose}>
            {mediaPurposeLabel(purpose)}
          </option>
        ))}
      </select>{' '}
      <button type="submit">Apply filters</button>{' '}
      <Link href="/media">Clear</Link>
    </form>
  );
}
