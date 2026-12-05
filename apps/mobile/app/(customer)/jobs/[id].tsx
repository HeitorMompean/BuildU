import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import {
  Body,
  Card,
  ErrorState,
  Heading,
  LoadingState,
  Notice,
  PrimaryButton,
  Screen,
  colors,
} from '../../../src/design-system/index.js';
import {
  cancelButtonLabel,
  describeError,
  formatSchedule,
  isCancellable,
  isEditable,
  locationText,
  saveEdit,
  statusLabel,
  validateEdit,
  CANCEL_REASON_MIN,
  type DraftErrors,
  type JobDto,
  type JobEdit,
} from '../../../src/features/jobs/index.js';
import { editFromJob } from '../../../src/features/jobs/edit.js';
import { cancelJob } from '../../../src/features/jobs/submit.js';
import { SubmissionGuard } from '../../../src/features/jobs/idempotency.js';
import { jobsApi } from '../../../src/features/jobs/api.js';
import { useJob } from '../../../src/features/jobs/use-jobs.js';
import { ChoiceRow, LabeledInput, ReadOnlyRow } from '../../../src/features/jobs/ui.js';

export default function CustomerJobDetailScreen(): React.JSX.Element {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : undefined;
  const { job, status, error, reload, replace } = useJob(id);

  if (status === 'loading') {
    return (
      <Screen>
        <LoadingState label="Loading this job" />
      </Screen>
    );
  }
  if (status === 'error' || !job) {
    const described = describeError(error);
    return (
      <Screen>
        <ErrorState title={described.title} message={described.message} onRetry={reload} />
      </Screen>
    );
  }
  return <JobDetail job={job} onReload={reload} onReplace={replace} />;
}

function JobDetail({
  job,
  onReload,
  onReplace,
}: {
  job: JobDto;
  onReload: () => void;
  onReplace: (job: JobDto) => void;
}): React.JSX.Element {
  const cancelGuard = useRef(new SubmissionGuard());
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState<JobEdit>(() => editFromJob(job));
  const [editErrors, setEditErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const editable = isEditable(job.status);
  const cancellable = isCancellable(job.status);

  async function save(): Promise<void> {
    if (saving) return;
    const errors = validateEdit(edit);
    setEditErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setSaving(true);
    setSaveError(null);
    const outcome = await saveEdit({ api: jobsApi, job, edit });
    setSaving(false);
    if (outcome.kind === 'saved') {
      onReplace(outcome.job);
      setEditing(false);
      return;
    }
    if (outcome.kind === 'invalid') {
      setEditErrors(outcome.errors);
      return;
    }
    const described = describeError(outcome.error);
    setSaveError(`${described.title}. ${described.message}`);
    if (described.conflict) onReload();
  }

  async function confirmCancel(): Promise<void> {
    if (cancelling) return;
    setCancelling(true);
    setCancelError(null);
    const outcome = await cancelJob({ api: jobsApi, job, reason, guard: cancelGuard.current });
    setCancelling(false);
    if (outcome.kind === 'cancelled') {
      onReplace(outcome.job);
      setConfirmingCancel(false);
      setReason('');
      return;
    }
    if (outcome.kind === 'invalid') {
      setReasonError(outcome.reason);
      return;
    }
    if (outcome.kind === 'blocked') {
      setCancelError('A cancellation request is already in progress.');
      return;
    }
    const described = describeError(outcome.error);
    setCancelError(`${described.title}. ${described.message}`);
    if (described.conflict) onReload();
  }

  return (
    <Screen>
      <Heading>{job.title}</Heading>
      <Text style={styles.status}>{statusLabel(job.status)}</Text>
      <Card>
        <ReadOnlyRow label="When" value={formatSchedule(job.schedule)} />
        <ReadOnlyRow label="Where" value={locationText(job.location)} />
        {job.location.exact ? null : (
          <Body>The exact address appears after a worker is booked.</Body>
        )}
      </Card>
      <Body>{job.description}</Body>

      {editable && !editing ? (
        <PrimaryButton label="Edit this job" onPress={() => setEditing(true)} />
      ) : null}

      {editing ? (
        <Card>
          <Heading>Edit job</Heading>
          <LabeledInput
            label="Title"
            value={edit.title}
            onChangeText={(title) => setEdit({ ...edit, title })}
            error={editErrors.title}
            maxLength={120}
          />
          <LabeledInput
            label="Description"
            value={edit.description}
            onChangeText={(description) => setEdit({ ...edit, description })}
            error={editErrors.description}
            multiline
            maxLength={4000}
          />
          <LabeledInput
            label="Start date and time"
            value={edit.startAt}
            onChangeText={(startAt) => setEdit({ ...edit, startAt })}
            error={editErrors.startAt}
            placeholder="2026-08-01T09:00"
            autoCapitalize="none"
          />
          <ChoiceRow
            label="Flexibility"
            value={edit.flexibility}
            onChange={(flexibility) =>
              setEdit({ ...edit, flexibility: flexibility === 'flexible' ? 'flexible' : 'fixed' })
            }
            options={[
              { value: 'fixed', label: 'Fixed time' },
              { value: 'flexible', label: 'Flexible' },
            ]}
          />
          {saveError === null ? null : <Text style={styles.error}>{saveError}</Text>}
          <PrimaryButton
            label={saving ? 'Saving changes' : 'Save changes'}
            onPress={() => {
              void save();
            }}
            disabled={saving}
          />
          <PrimaryButton
            label="Discard changes"
            onPress={() => {
              setEditing(false);
              setEdit(editFromJob(job));
              setEditErrors({});
              setSaveError(null);
            }}
          />
        </Card>
      ) : null}

      {cancellable && !confirmingCancel ? (
        <PrimaryButton label="Cancel this job" onPress={() => setConfirmingCancel(true)} />
      ) : null}

      {confirmingCancel ? (
        <Card>
          <Heading>Cancel this job?</Heading>
          <Notice>This cannot be undone. Any quotes already submitted will be closed.</Notice>
          <LabeledInput
            label="Reason"
            value={reason}
            onChangeText={(value) => {
              setReason(value);
              setReasonError(null);
            }}
            error={reasonError ?? undefined}
            hint={`At least ${CANCEL_REASON_MIN} characters`}
            multiline
            maxLength={500}
          />
          {cancelError === null ? null : <Text style={styles.error}>{cancelError}</Text>}
          <PrimaryButton
            label={cancelButtonLabel(cancelling)}
            onPress={() => {
              void confirmCancel();
            }}
            disabled={cancelling}
          />
          <PrimaryButton
            label="Keep the job"
            onPress={() => {
              setConfirmingCancel(false);
              setCancelError(null);
              setReasonError(null);
            }}
            disabled={cancelling}
          />
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  status: { fontSize: 15, fontWeight: '600', color: colors.primary },
  error: { color: colors.danger, fontSize: 14 },
});
