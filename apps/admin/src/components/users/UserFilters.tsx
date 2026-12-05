import { USER_STATUSES, type UserListFilters } from '../../features/users/filters';
import { userStatusLabel } from '../../features/users/labels';

/** Filters are a plain GET form: no client state, and the URL stays shareable. */
export function UserFilters({ filters }: { filters: UserListFilters }): React.JSX.Element {
  return (
    <form method="get" action="/users" role="search" aria-label="Filter accounts">
      <p>
        <label htmlFor="user-query">Email or display name</label>{' '}
        <input
          id="user-query"
          name="query"
          type="search"
          maxLength={120}
          defaultValue={filters.query ?? ''}
        />
      </p>
      <p>
        <label htmlFor="user-status">Account status</label>{' '}
        <select id="user-status" name="status" defaultValue={filters.status ?? ''}>
          <option value="">Any status</option>
          {USER_STATUSES.map((status) => (
            <option key={status} value={status}>
              {userStatusLabel(status)}
            </option>
          ))}
        </select>
      </p>
      <button type="submit">Apply filters</button>
    </form>
  );
}
