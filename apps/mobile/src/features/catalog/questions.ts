/**
 * Dynamic catalog questions.
 *
 * The schema is not part of the current non-payment contract: `ServiceDto`
 * exposes only `requirementSchemaVersion`, so `questionsForService()` returns
 * no questions until the contract returns the definitions (CONTRACTS lease).
 * The rendering/validation machinery below is complete and tested so the
 * contract change is the only remaining step.
 */
export const QUESTION_KINDS = ['text', 'long-text', 'number', 'select', 'boolean'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export interface RequirementQuestion {
  readonly key: string;
  readonly label: string;
  readonly help: string | null;
  readonly required: boolean;
  readonly kind: QuestionKind;
  readonly options: readonly string[];
  readonly maxLength: number | null;
}

/** Opaque description of one question as it would arrive from the API. */
export interface RequirementSchemaSource {
  readonly requirementSchemaVersion: string;
  readonly questions?: readonly unknown[];
}

export type RequirementAnswers = Readonly<Record<string, string>>;
export type QuestionErrors = Readonly<Record<string, string>>;

const KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function parseQuestion(raw: unknown): RequirementQuestion | null {
  const record = asRecord(raw);
  if (!record) return null;
  const key = record['key'];
  const label = record['label'];
  const kind = record['kind'];
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) return null;
  if (typeof label !== 'string' || label.trim().length === 0) return null;
  if (typeof kind !== 'string' || !QUESTION_KINDS.includes(kind as QuestionKind)) return null;
  const options = Array.isArray(record['options'])
    ? record['options'].filter((option): option is string => typeof option === 'string')
    : [];
  if (kind === 'select' && options.length === 0) return null;
  const help = typeof record['help'] === 'string' ? record['help'] : null;
  const maxLength = typeof record['maxLength'] === 'number' && Number.isInteger(record['maxLength'])
    ? record['maxLength']
    : null;
  return {
    key,
    label,
    help,
    required: record['required'] === true,
    kind: kind as QuestionKind,
    options,
    maxLength,
  };
}

/** Defensive parse: malformed questions are dropped, never rendered. */
export function normalizeQuestions(schema: RequirementSchemaSource | null | undefined): RequirementQuestion[] {
  if (!schema || !Array.isArray(schema.questions)) return [];
  const seen = new Set<string>();
  const questions: RequirementQuestion[] = [];
  for (const raw of schema.questions) {
    const question = parseQuestion(raw);
    if (!question || seen.has(question.key)) continue;
    seen.add(question.key);
    questions.push(question);
  }
  return questions;
}

export function questionsForService(_service: {
  readonly requirementSchemaVersion: string;
  readonly id: string;
}): RequirementQuestion[] {
  // ServiceDto carries only the version today; see the module comment.
  return [];
}

export function isBlankAnswer(value: string | undefined): boolean {
  return value === undefined || value.trim().length === 0;
}

export function validateAnswers(
  questions: readonly RequirementQuestion[],
  answers: RequirementAnswers,
): QuestionErrors {
  const errors: Record<string, string> = {};
  for (const question of questions) {
    const raw = answers[question.key];
    if (isBlankAnswer(raw)) {
      if (question.required) errors[question.key] = `${question.label} is required.`;
      continue;
    }
    const value = (raw as string).trim();
    if (question.maxLength !== null && value.length > question.maxLength) {
      errors[question.key] = `${question.label} must be ${question.maxLength} characters or fewer.`;
      continue;
    }
    if (question.kind === 'number' && !/^\d+(\.\d+)?$/.test(value)) {
      errors[question.key] = `${question.label} must be a number.`;
      continue;
    }
    if (question.kind === 'boolean' && value !== 'true' && value !== 'false') {
      errors[question.key] = `${question.label} must be yes or no.`;
      continue;
    }
    if (question.kind === 'select' && !question.options.includes(value)) {
      errors[question.key] = `Choose one of the offered options for ${question.label}.`;
    }
  }
  return errors;
}

/** Only answered questions are sent; the API keeps the rest unset. */
export function toRequirementMap(
  questions: readonly RequirementQuestion[],
  answers: RequirementAnswers,
): Record<string, string> | undefined {
  const map: Record<string, string> = {};
  for (const question of questions) {
    const raw = answers[question.key];
    if (isBlankAnswer(raw)) continue;
    map[question.key] = (raw as string).trim();
  }
  return Object.keys(map).length > 0 ? map : undefined;
}
