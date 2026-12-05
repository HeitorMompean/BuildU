import Link from 'next/link';
import type { AdminUser } from '../../features/users/api';
import { userStatusLabel } from '../../features/users/labels';

export function UsersTable({ users }: { users: readonly AdminUser[] }): React.JSX.Element {
  return (
    <table>
      <caption>Accounts</caption>
      <thead>
        <tr>
          <th scope="col">Account</th>
          <th scope="col">Email</th>
          <th scope="col">Status</th>
          <th scope="col">Roles</th>
          <th scope="col">Created</th>
        </tr>
      </thead>
      <tbody>
        {users.length === 0 ? (
          <tr>
            <td colSpan={5}>No accounts match these filters.</td>
          </tr>
        ) : (
          users.map((user) => (
            <tr key={user.id}>
              <th scope="row">
                <Link href={`/users/${user.id}`}>{user.displayName || 'Unnamed account'}</Link>
              </th>
              <td>{user.email}</td>
              <td>{userStatusLabel(user.status)}</td>
              <td>{user.roles.join(', ') || '—'}</td>
              <td>{user.createdAt.slice(0, 10)}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
