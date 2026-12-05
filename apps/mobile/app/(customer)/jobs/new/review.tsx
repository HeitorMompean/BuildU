import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import {
  Body,
  Card,
  Heading,
  Notice,
  PrimaryButton,
  Screen,
  colors,
} from '../../../../src/design-system/index.js';
import { questionsForService } from '../../../../src/features/catalog/questions.js';
import { submitButtonLabel } from '../../../../src/features/jobs/a11y.js';
import { jobsApi } from '../../../../src/features/jobs/api.js';
import { useJobDraft } from '../../../../src/features/jobs/draft-context.js';
import { buildSchedule, type DraftErrors } from '../../../../src/features/jobs/draft.js';
import { describeError } from '../../../../src/features/jobs/errors.js';
import { formatSchedule } from '../../../../src/features/jobs/format.js';
import { SubmissionGuard } from '../../../../src/features/jobs/idempotency.js';
import { submitDraft } from '../../../../src/features/jobs/submit.js';
import { ReadOnlyRow } from '../../../../src/features/jobs/ui.js';

export default function JobReviewStep(): React.JSX.Element {
  const { draft, reset } = useJobDraft();
  const guard = useRef(new SubmissionGuard());
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const schedule = buildSchedule(draft);
  const location = draft.location;
  // Same seam as the details step: empty until the catalog contract exposes
  // the question definitions.
  const questions =
    draft.requirementSchemaVersion === null
      ? []
      : questionsForService({
          id: draft.serviceId ?? '',
          requirementSchemaVersion: draft.requirementSchemaVersion,
        });

  async function post(): Promise<void> {
    if (submitting) return;
    setSubmitting(true);
    setFailure(null);
    const outcome = await submitDraft({ draft, questions, api: jobsApi, guard: guard.current });
    if (outcome.kind === 'submitted') {
      reset();
      router.replace({ pathname: '/(customer)/jobs/[id]', params: { id: outcome.job.id } });
      return;
    }
    setSubmitting(false);
    if (outcome.kind === 'invalid') {
      setErrors(outcome.errors);
      return;
    }
    if (outcome.kind === 'blocked') {
      setFailure('This job is already being posted.');
      return;
    }
    const described = describeError(outcome.error);
    setFailure(`${described.title}. ${described.message}`);
  }

  const fieldErrors = Object.values(errors);

  return (
    <Screen>
      <Heading>Review your job</Heading>
      <Card>
        <ReadOnlyRow label="Service" value={draft.serviceName ?? 'Not chosen'} />
        <ReadOnlyRow label="Title" value={draft.title.trim() || 'Not provided'} />
        <ReadOnlyRow
          label="When"
          value={schedule === null ? 'Not chosen' : formatSchedule(schedule)}
        />
        <ReadOnlyRow
          label="Where"
          value={
            location === null
              ? 'Not provided'
              : [
                  location.addressLine1,
                  location.addressLine2,
                  location.city,
                  location.postcode,
                ]
                  .filter((part): part is string => typeof part === 'string' && part.length > 0)
                  .join(', ')
          }
        />
      </Card>
      <Body>{draft.description.trim() || 'No description yet.'}</Body>
      <Notice>Nothing is charged now. Workers will send quotes for you to choose from.</Notice>
      {fieldErrors.length > 0 ? (
        <Text style={styles.error}>{fieldErrors.join(' ')}</Text>
      ) : null}
      {failure === null ? null : <Text style={styles.error}>{failure}</Text>}
      <PrimaryButton
        label={submitButtonLabel(submitting)}
        onPress={() => {
          void post();
        }}
        disabled={submitting}
      />
      <PrimaryButton label="Back to location" onPress={() => router.back()} disabled={submitting} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  error: { color: colors.danger, fontSize: 14 },
});
