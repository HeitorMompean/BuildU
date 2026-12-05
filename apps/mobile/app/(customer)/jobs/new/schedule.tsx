import { router } from 'expo-router';
import { useState } from 'react';
import { Body, Heading, PrimaryButton, Screen } from '../../../../src/design-system/index.js';
import { useJobDraft } from '../../../../src/features/jobs/draft-context.js';
import { validateSchedule, type DraftErrors } from '../../../../src/features/jobs/draft.js';
import { ChoiceRow, LabeledInput } from '../../../../src/features/jobs/ui.js';

export default function JobScheduleStep(): React.JSX.Element {
  const { draft, update } = useJobDraft();
  const [errors, setErrors] = useState<DraftErrors>({});

  function next(): void {
    const nextErrors = validateSchedule(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    router.push('/(customer)/jobs/new/location');
  }

  return (
    <Screen>
      <Heading>When should the work happen?</Heading>
      <Body>Enter the date and time in local time, for example 2026-08-01T09:00.</Body>
      <LabeledInput
        label="Start date and time"
        value={draft.startAt}
        onChangeText={(startAt) => update({ startAt })}
        error={errors.startAt}
        placeholder="2026-08-01T09:00"
        autoCapitalize="none"
      />
      <LabeledInput
        label="End date and time (optional)"
        value={draft.endAt}
        onChangeText={(endAt) => update({ endAt })}
        error={errors.endAt}
        placeholder="2026-08-01T12:00"
        autoCapitalize="none"
      />
      <ChoiceRow
        label="How flexible is this time?"
        value={draft.flexibility}
        onChange={(value) =>
          update({ flexibility: value === 'flexible' ? 'flexible' : 'fixed' })
        }
        options={[
          { value: 'fixed', label: 'It must be this time' },
          { value: 'flexible', label: 'A nearby time is fine' },
        ]}
      />
      <PrimaryButton label="Continue to location" onPress={next} />
    </Screen>
  );
}
