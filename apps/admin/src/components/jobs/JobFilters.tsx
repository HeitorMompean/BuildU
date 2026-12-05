import { JOB_STATUSES, type JobListFilters } from '../../features/jobs/filters';
import { jobStatusLabel } from '../../features/jobs/labels';

export function JobFilters({ filters }: { filters: JobListFilters }): React.JSX.Element {
  return (
    <form method="get" action="/jobs" role="search" aria-label="Filter jobs">
      <p>
        <label htmlFor="job-query">Title or reference</label>{' '}
        <input
          id="job-query"
          name="query"
          type="search"
          maxLength={120}
          defaultValue={filters.query ?? ''}
        />
      </p>
      <p>
        <label htmlFor="job-status">Status</label>{' '}
        <select id="job-status" name="status" defaultValue={filters.status ?? ''}>
          <option value="">Any status</option>
          {JOB_STATUSES.map((status) => (
            <option key={status} value={status}>
              {jobStatusLabel(status)}
            </option>
          ))}
        </select>
      </p>
      <p>
        <label htmlFor="job-customer">Customer id</label>{' '}
        <input
          id="job-customer"
          name="customerId"
          maxLength={36}
          defaultValue={filters.customerId ?? ''}
          aria-describedby="job-customer-hint"
        />
        <br />
        <small id="job-customer-hint">A full account id; partial ids are ignored.</small>
      </p>
      <button type="submit">Apply filters</button>
    </form>
  );
}
