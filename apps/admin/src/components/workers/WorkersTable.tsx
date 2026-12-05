import Link from 'next/link';
import type { AdminWorker } from '../../features/workers/api';
import { verificationStatusLabel } from '../../features/workers/labels';

export function WorkersTable({ workers }: { workers: readonly AdminWorker[] }): React.JSX.Element {
  return (
    <table>
      <caption>Worker profiles</caption>
      <thead>
        <tr>
          <th scope="col">Worker</th>
          <th scope="col">Verification</th>
          <th scope="col">Ratings</th>
          <th scope="col">Created</th>
        </tr>
      </thead>
      <tbody>
        {workers.length === 0 ? (
          <tr>
            <td colSpan={4}>No workers match these filters.</td>
          </tr>
        ) : (
          workers.map((worker) => (
            <tr key={worker.id}>
              <th scope="row">
                <Link href={`/workers/${worker.id}`}>{worker.displayName || 'Unnamed worker'}</Link>
              </th>
              <td>{verificationStatusLabel(worker.verificationStatus)}</td>
              <td>{worker.ratingCount}</td>
              <td>{worker.createdAt.slice(0, 10)}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
