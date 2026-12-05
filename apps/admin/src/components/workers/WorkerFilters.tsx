import { VERIFICATION_STATUSES, type WorkerListFilters } from '../../features/workers/filters';
import { verificationStatusLabel } from '../../features/workers/labels';

export function WorkerFilters({ filters }: { filters: WorkerListFilters }): React.JSX.Element {
  return (
    <form method="get" action="/workers" role="search" aria-label="Filter workers">
      <p>
        <label htmlFor="worker-query">Name</label>{' '}
        <input
          id="worker-query"
          name="query"
          type="search"
          maxLength={120}
          defaultValue={filters.query ?? ''}
        />
      </p>
      <p>
        <label htmlFor="worker-verification">Verification</label>{' '}
        <select
          id="worker-verification"
          name="verificationStatus"
          defaultValue={filters.verificationStatus ?? ''}
        >
          <option value="">Any verification state</option>
          {VERIFICATION_STATUSES.map((status) => (
            <option key={status} value={status}>
              {verificationStatusLabel(status)}
            </option>
          ))}
        </select>
      </p>
      <button type="submit">Apply filters</button>
    </form>
  );
}
