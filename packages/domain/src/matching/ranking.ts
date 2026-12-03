import type { WorkerId } from '../common/ids.js';
import { fail, type Result, ok } from '../common/result.js';

/**
 * Explainable, deterministic ranking over already-eligible candidates.
 *
 * Every input is supplied by the caller (distance, rating, experience,
 * availability fit, current load). Ties are broken by worker id ascending so
 * the same inputs always produce the same order, on any machine.
 */
export interface RankableWorker {
  readonly workerId: WorkerId;
  readonly distanceKm: number;
  /** 0..5; the existing review scale. */
  readonly rating: number;
  readonly completedJobs: number;
  /** 0..1 overlap of availability with the requested window. */
  readonly availabilityFit: number;
  readonly activeOpportunities: number;
  readonly maxActiveOpportunities: number;
}

export interface RankingWeights {
  readonly proximity: number;
  readonly rating: number;
  readonly experience: number;
  readonly availability: number;
  readonly load: number;
}

export const DEFAULT_RANKING_WEIGHTS: RankingWeights = {
  proximity: 40,
  rating: 25,
  experience: 15,
  availability: 10,
  load: 10,
};

export interface RankedCandidate {
  readonly workerId: WorkerId;
  readonly score: number;
  readonly reasons: readonly string[];
}

export interface RankingInput {
  readonly candidates: readonly RankableWorker[];
  readonly maxDistanceKm: number;
  readonly weights?: RankingWeights;
}

const EXPERIENCE_CAP = 50;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function validate(worker: RankableWorker, maxDistanceKm: number): string | undefined {
  if (!Number.isFinite(worker.distanceKm) || worker.distanceKm < 0) return 'invalid distance';
  if (!Number.isFinite(worker.rating) || worker.rating < 0 || worker.rating > 5) return 'invalid rating';
  if (!Number.isFinite(worker.completedJobs) || worker.completedJobs < 0) return 'invalid completed jobs';
  if (!Number.isFinite(worker.availabilityFit)) return 'invalid availability fit';
  if (!Number.isSafeInteger(worker.activeOpportunities) || worker.activeOpportunities < 0) {
    return 'invalid active opportunities';
  }
  if (!Number.isSafeInteger(worker.maxActiveOpportunities) || worker.maxActiveOpportunities <= 0) {
    return 'invalid opportunity capacity';
  }
  if (!Number.isFinite(maxDistanceKm) || maxDistanceKm <= 0) return 'invalid max distance';
  return undefined;
}

function sumWeights(weights: RankingWeights): number {
  return (
    weights.proximity + weights.rating + weights.experience + weights.availability + weights.load
  );
}

/**
 * Scores each candidate 0..100 and returns them highest first. Invalid inputs
 * are rejected rather than silently ranked, because a wrong order sends work
 * to the wrong worker.
 */
export function rankCandidates(input: RankingInput): Result<readonly RankedCandidate[]> {
  const weights = input.weights ?? DEFAULT_RANKING_WEIGHTS;
  const totalWeights = sumWeights(weights);

  if (!Number.isFinite(totalWeights) || totalWeights <= 0) {
    return fail('INVALID_RANKING_INPUT', 'ranking weights must sum to a positive number');
  }

  const scored: RankedCandidate[] = [];

  for (const candidate of input.candidates) {
    const problem = validate(candidate, input.maxDistanceKm);
    if (problem !== undefined) {
      return fail('INVALID_RANKING_INPUT', problem, { workerId: candidate.workerId });
    }

    const proximity = clamp01(1 - candidate.distanceKm / input.maxDistanceKm);
    const rating = clamp01(candidate.rating / 5);
    const experience = clamp01(candidate.completedJobs / EXPERIENCE_CAP);
    const availability = clamp01(candidate.availabilityFit);
    const load = clamp01(1 - candidate.activeOpportunities / candidate.maxActiveOpportunities);

    const weighted =
      weights.proximity * proximity +
      weights.rating * rating +
      weights.experience * experience +
      weights.availability * availability +
      weights.load * load;

    const score = Math.round((weighted / totalWeights) * 10_000) / 100;

    scored.push({
      workerId: candidate.workerId,
      score,
      reasons: [
        `proximity=${proximity.toFixed(2)}`,
        `rating=${rating.toFixed(2)}`,
        `experience=${experience.toFixed(2)}`,
        `availability=${availability.toFixed(2)}`,
        `load=${load.toFixed(2)}`,
      ],
    });
  }

  const ranked = [...scored].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return left.workerId < right.workerId ? -1 : left.workerId > right.workerId ? 1 : 0;
  });

  return ok(ranked);
}
