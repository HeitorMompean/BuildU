import Link from 'next/link';
import type { AdminJob } from '../../features/jobs/api';
import { jobStatusLabel } from '../../features/jobs/labels';
import { toJobRow } from '../../features/jobs/privacy';

export function JobsTable({ jobs }: { jobs: readonly AdminJob[] }): React.JSX.Element {
  const rows = jobs.map(toJobRow);
  return (
    <table>
      <caption>Jobs</caption>
      <thead>
        <tr>
          <th scope="col">Job</th>
          <th scope="col">Status</th>
          <th scope="col">Area</th>
          <th scope="col">Desired start</th>
          <th scope="col">Created</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={5}>No jobs match these filters.</td>
          </tr>
        ) : (
          rows.map((row) => (
            <tr key={row.id}>
              <th scope="row">
                <Link href={`/jobs/${row.id}`}>{row.title}</Link>
              </th>
              <td>{jobStatusLabel(row.status)}</td>
              <td>{row.area}</td>
              <td>{row.scheduledStart.slice(0, 16).replace('T', ' ')} UTC</td>
              <td>{row.createdAt.slice(0, 10)}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
