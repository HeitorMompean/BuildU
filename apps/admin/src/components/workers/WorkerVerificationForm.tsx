import type { AdminWorker } from '../../features/workers/api';
import { DECISION_LABELS, VERIFICATION_DECISIONS } from '../../features/workers/verification';

export function WorkerVerificationForm({
  worker,
  action,
}: {
  worker: AdminWorker;
  action: (formData: FormData) => Promise<void>;
}): React.JSX.Element {
  // The version makes the decision a guarded transition: a stale page (or a
  // duplicated submit) is rejected upstream instead of deciding twice.
  return (
    <form action={action} aria-labelledby="verification-heading">
      <h2 id="verification-heading">Verification decision</h2>
      <input type="hidden" name="id" value={worker.id} />
      <input type="hidden" name="version" value={worker.version} />
      <fieldset>
        <legend>Decision</legend>
        {VERIFICATION_DECISIONS.map((decision) => (
          <p key={decision}>
            <label>
              <input
                type="radio"
                name="decision"
                value={decision}
                defaultChecked={decision === 'verify'}
                required
              />{' '}
              {DECISION_LABELS[decision]}
            </label>
          </p>
        ))}
      </fieldset>
      <p>
        <label htmlFor="verification-reason">Reason (recorded in the audit log)</label>
        <br />
        <textarea
          id="verification-reason"
          name="reason"
          required
          minLength={3}
          maxLength={500}
          rows={3}
          aria-describedby="verification-reason-hint"
        />
        <br />
        <small id="verification-reason-hint">3 to 500 characters.</small>
      </p>
      <p>
        <label>
          <input type="checkbox" name="confirm" value="yes" required /> I confirm this decision
          and understand it is audited.
        </label>
      </p>
      <button type="submit">Record decision</button>
    </form>
  );
}
