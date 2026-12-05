import { describe, expect, it } from 'vitest';
import {
  normalizeQuestions,
  questionsForService,
  toRequirementMap,
  validateAnswers,
  type RequirementQuestion,
} from './questions.js';

const QUESTIONS: RequirementQuestion[] = [
  { key: 'access', label: 'Access notes', help: null, required: true, kind: 'long-text', options: [], maxLength: 20 },
  { key: 'parking', label: 'Is parking available?', help: null, required: false, kind: 'select', options: ['Yes', 'No'], maxLength: null },
  { key: 'floors', label: 'How many floors?', help: null, required: false, kind: 'number', options: [], maxLength: null },
];

describe('normalizeQuestions', () => {
  it('keeps well-formed questions and drops malformed ones', () => {
    const normalized = normalizeQuestions({
      requirementSchemaVersion: '2026-01',
      questions: [
        { key: 'ok', label: 'Fine', kind: 'text' },
        { key: 'BAD KEY', label: 'Bad key', kind: 'text' },
        { key: 'badkind', label: 'Bad kind', kind: 'colour' },
        { key: 'selectNoOptions', label: 'Empty', kind: 'select', options: [] },
        { key: 'ok', label: 'Duplicate', kind: 'text' },
      ],
    });
    expect(normalized.map((question) => question.key)).toEqual(['ok']);
  });

  it('returns nothing when the contract has no definitions', () => {
    expect(normalizeQuestions(null)).toEqual([]);
    expect(normalizeQuestions({ requirementSchemaVersion: '2026-01' })).toEqual([]);
    expect(
      questionsForService({ id: 's1', requirementSchemaVersion: '2026-01' }),
    ).toEqual([]);
  });
});

describe('validateAnswers', () => {
  it('requires required answers', () => {
    expect(validateAnswers(QUESTIONS, {})['access']).toContain('required');
  });

  it('enforces length, number, and option rules', () => {
    const errors = validateAnswers(QUESTIONS, {
      access: 'x'.repeat(21),
      parking: 'Maybe',
      floors: 'many',
    });
    expect(errors['access']).toContain('20 characters');
    expect(errors['parking']).toContain('offered options');
    expect(errors['floors']).toContain('number');
  });

  it('accepts valid answers', () => {
    expect(validateAnswers(QUESTIONS, { access: 'Gate code 4321', parking: 'Yes', floors: '2' })).toEqual({});
  });
});

describe('toRequirementMap', () => {
  it('trims answers and omits blanks', () => {
    expect(toRequirementMap(QUESTIONS, { access: '  Gate code 4321  ', parking: '  ' })).toEqual({
      access: 'Gate code 4321',
    });
  });

  it('returns undefined when nothing was answered', () => {
    expect(toRequirementMap(QUESTIONS, {})).toBeUndefined();
  });
});
