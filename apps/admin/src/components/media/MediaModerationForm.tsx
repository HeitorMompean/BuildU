// R07-C: confirm-and-submit moderation form. The version it rendered is
// submitted with the decision so a stale page becomes a conflict instead of a
// second decision; the server action repeats the permission check.
import type { MediaAsset } from '../../features/media/api';
import { canApprove, canReject } from '../../features/media/labels';

export function MediaModerationForm({
  asset,
  action,
}: {
  readonly asset: MediaAsset;
  readonly action: (formData: FormData) => Promise<void>;
}): React.JSX.Element {
  const approve = canApprove(asset.status);
  const reject = canReject(asset.status);

  return (
    <form action={action} aria-label="Moderate media asset">
      <input type="hidden" name="id" value={asset.id} />
      <input type="hidden" name="version" value={asset.version} />

      <fieldset>
        <legend>Decision</legend>
        <label>
          <input type="radio" name="decision" value="approve" disabled={!approve} required /> Approve
        </label>{' '}
        <label>
          <input type="radio" name="decision" value="reject" disabled={!reject} required /> Reject
        </label>
      </fieldset>
      {!approve ? (
        <p role="note">Approval is only possible once processing has finished and the asset is ready.</p>
      ) : null}

      <p>
        <label htmlFor="media-reason">Reason (recorded in the audit trail)</label>
      </p>
      <textarea id="media-reason" name="reason" required minLength={3} maxLength={500} rows={3} />

      <p>
        <label>
          <input type="checkbox" name="confirm" value="yes" required /> I have reviewed this asset and
          want to record this decision.
        </label>
      </p>

      <button type="submit" disabled={!approve && !reject}>
        Record decision
      </button>
    </form>
  );
}
