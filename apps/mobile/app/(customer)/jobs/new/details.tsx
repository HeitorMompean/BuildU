import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  Body,
  Heading,
  PrimaryButton,
  Screen,
  colors,
  spacing,
} from '../../../../src/design-system/index.js';
import { questionsForService, validateAnswers } from '../../../../src/features/catalog/questions.js';
import { useJobDraft } from '../../../../src/features/jobs/draft-context.js';
import { canContinue, validateDraftStep, type DraftErrors } from '../../../../src/features/jobs/draft.js';
import { LabeledInput } from '../../../../src/features/jobs/ui.js';

export default function JobDetailsStep(): React.JSX.Element {
  const { draft, update } = useJobDraft();
  const [errors, setErrors] = useState<DraftErrors>({});
  const [answerErrors, setAnswerErrors] = useState<Readonly<Record<string, string>>>({});

  // `ServiceDto` exposes only the schema version today, so this is empty until
  // the contract returns the question definitions.
  const questions =
    draft.requirementSchemaVersion === null
      ? []
      : questionsForService({
          id: draft.serviceId ?? '',
          requirementSchemaVersion: draft.requirementSchemaVersion,
        });

  function next(): void {
    const nextErrors = validateDraftStep('details', draft, questions);
    const nextAnswerErrors = validateAnswers(questions, draft.answers);
    setErrors(nextErrors);
    setAnswerErrors(nextAnswerErrors);
    if (!canContinue('details', draft, questions)) return;
    router.push('/(customer)/jobs/new/schedule');
  }

  return (
    <Screen>
      <Heading>Describe the job</Heading>
      <Body>{draft.serviceName ?? 'Selected service'}</Body>
      <LabeledInput
        label="Job title"
        value={draft.title}
        onChangeText={(title) => update({ title })}
        error={errors.title}
        placeholder="e.g. Fix a leaking kitchen tap"
        maxLength={120}
      />
      <LabeledInput
        label="What needs doing?"
        value={draft.description}
        onChangeText={(description) => update({ description })}
        error={errors.description}
        hint="Include access notes and anything a worker should bring"
        multiline
        maxLength={4000}
      />

      {questions.map((question) => {
        const answer = draft.answers[question.key] ?? '';
        const error = answerErrors[question.key];
        const setAnswer = (value: string) =>
          update({ answers: { ...draft.answers, [question.key]: value } });
        if (question.kind === 'boolean') {
          return (
            <View key={question.key} style={styles.question}>
              <Text style={styles.questionLabel}>{question.label}</Text>
              {question.help === null ? null : <Body>{question.help}</Body>}
              <View style={styles.row}>
                <PrimaryButton label="Yes" onPress={() => setAnswer('true')} />
                <PrimaryButton label="No" onPress={() => setAnswer('false')} />
              </View>
              {answer === '' ? null : <Body>Selected: {answer}</Body>}
              {error === undefined ? null : <Text style={styles.error}>{error}</Text>}
            </View>
          );
        }
        if (question.kind === 'select') {
          return (
            <View key={question.key} style={styles.question}>
              <Text style={styles.questionLabel}>{question.label}</Text>
              <View style={styles.row}>
                {question.options.map((option) => (
                  <PrimaryButton
                    key={option}
                    label={option}
                    onPress={() => setAnswer(option)}
                  />
                ))}
              </View>
              {error === undefined ? null : <Text style={styles.error}>{error}</Text>}
            </View>
          );
        }
        return (
          <LabeledInput
            key={question.key}
            label={question.label}
            value={answer}
            onChangeText={setAnswer}
            error={error}
            hint={question.help ?? undefined}
            multiline={question.kind === 'long-text'}
            keyboardType={question.kind === 'number' ? 'numeric' : 'default'}
            {...(question.maxLength === null ? {} : { maxLength: question.maxLength })}
          />
        );
      })}

      <PrimaryButton label="Continue to scheduling" onPress={next} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  question: { gap: spacing.xs },
  questionLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  error: { color: colors.danger, fontSize: 14 },
});
