import type { AdminUser } from '../../features/users/api';
import { USER_STATUS_ACTIONS } from '../../features/users/filters';
import { userStatusLabel } from '../../features/users/labels';

export function UserStatusForm({
  user,
  action,
}: {
  user: AdminUser;
  action: (formData: FormData) => Promise<void>;
}): React.JSX.Element {
  // The version rendered with the form is what makes a replayed submission
  // fail upstream instead of applying twice.
  return (
    <form action={action} aria-labelledby="user-status-heading">
      <h2 id="user-status-heading">Change account status</h2>
      <input type="hidden" name="id" value={user.id} />
      <input type="hidden" name="version" value={user.version} />
      <p>
        <label htmlFor="user-status-change">New status</label>{' '}
        <select id="user-status-change" name="status" defaultValue="suspended" required>
          {USER_STATUS_ACTIONS.map((status) => (
            <option key={status} value={status}>
              {userStatusLabel(status)}
            </option>
          ))}
        </select>
      </p>
      <p>
        <label htmlFor="user-status-reason">Reason (recorded in the audit log)</label>
        <br />
        <textarea
          id="user-status-reason"
          name="reason"
          required
          minLength={3}
          maxLength={500}
          rows={3}
          aria-describedby="user-status-reason-hint"
        />
        <br />
        <small id="user-status-reason-hint">3 to 500 characters.</small>
      </p>
      <p>
        <label>
          <input type="checkbox" name="confirm" value="yes" required /> I confirm this decision
          and understand it is audited.
        </label>
      </p>
      <button type="submit">Apply status change</button>
    </form>
  );
}
