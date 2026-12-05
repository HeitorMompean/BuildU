import { Injectable } from '@nestjs/common';
// Temporary deep import: `@hs/domain`'s package entry points at dist/index.js
// while tsc emits dist/src/index.js, so the bare specifier cannot resolve at
// runtime yet. Fixing that needs the ROOT lease; see the PR blockers.
import {
  evaluateEligibility,
  rankCandidates,
  type AvailabilityWindow,
  type IneligibilityReason,
  type Instant,
  type WorkerVerificationState,
} from '@hs/domain/src/index.js';

import { AppError } from '../../common/errors/app-error.js';
import type {
  AvailabilityRow,
  CandidateRecord,
  JobForMatching,
} from './matching.repository.js';

export interface RankedMatch {
  readonly candidate: CandidateRecord;
  readonly score: number;
  readonly rank: number;
  readonly reasons: readonly string[];
}

export interface RejectedCandidate {
  readonly workerId: string;
  readonly reasons: readonly IneligibilityReason[];
}

export interface RankingOutcome {
  readonly ranked: readonly RankedMatch[];
  readonly rejected: readonly RejectedCandidate[];
  readonly evaluated: number;
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

function utcDayStart(millis: number): number {
  const date = new Date(millis);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/**
 * `worker_availability` stores weekday/minute windows in UTC (there is no
 * timezone column). A window is expanded onto the concrete days around the
 * requested schedule so eligibility and availability fit are computed from
 * the same instants.
 */
export function expandAvailability(
  rows: readonly AvailabilityRow[],
  startMs: number,
  endMs: number,
): AvailabilityWindow[] {
  const windows: AvailabilityWindow[] = [];
  const firstDay = utcDayStart(startMs) - DAY_MS;
  const lastDay = utcDayStart(endMs) + DAY_MS;
  for (let day = firstDay; day <= lastDay; day += DAY_MS) {
    const weekday = new Date(day).getUTCDay();
    for (const row of rows) {
      if (row.dayOfWeek !== weekday) continue;
      const start = new Date(day + row.startMinute * MINUTE_MS).toISOString();
      const end = new Date(day + row.endMinute * MINUTE_MS).toISOString();
      windows.push({ start: start as Instant, end: end as Instant });
    }
  }
  return windows;
}

/** Merged overlap of the availability windows with `[startMs, endMs)`. */
export function overlapMinutes(
  windows: readonly AvailabilityWindow[],
  startMs: number,
  endMs: number,
): number {
  const ranges = windows
    .map((window) => ({ start: Date.parse(window.start), end: Date.parse(window.end) }))
    .filter((range) => Number.isFinite(range.start) && Number.isFinite(range.end) && range.end > range.start)
    .sort((left, right) => left.start - right.start);

  let total = 0;
  let coveredUntil = startMs;
  for (const range of ranges) {
    const from = Math.max(range.start, startMs, coveredUntil);
    const to = Math.min(range.end, endMs);
    if (to <= from) continue;
    total += to - from;
    coveredUntil = to;
  }
  return total / MINUTE_MS;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function isVerificationState(value: string): value is WorkerVerificationState {
  return (
    value === 'unsubmitted' ||
    value === 'pending' ||
    value === 'verified' ||
    value === 'rejected' ||
    value === 'suspended'
  );
}

/**
 * Deterministic, explainable ranking over the bounded PostGIS candidate set.
 *
 * Distance comes from PostGIS (`ST_Distance`, metres); every other input is
 * read from the candidate row. Bare `rankCandidates` keeps the ordering
 * stable for equal scores and returns the per-factor reasons that are logged
 * with the run.
 */
@Injectable()
export class RankingService {
  evaluate(
    candidates: readonly CandidateRecord[],
    job: JobForMatching,
    radiusMeters: number,
  ): RankingOutcome {
    const scheduleStart = job.scheduleStart ? job.scheduleStart.getTime() : Number.NaN;
    const scheduleEnd = job.scheduleEnd ? job.scheduleEnd.getTime() : Number.NaN;
    const hasSchedule =
      Number.isFinite(scheduleStart) && Number.isFinite(scheduleEnd) && scheduleEnd > scheduleStart;

    const rejected: RejectedCandidate[] = [];
    const rankable: Array<{ candidate: CandidateRecord; availabilityFit: number; distanceKm: number }> = [];

    for (const candidate of candidates) {
      const distanceKm = candidate.distanceMeters / 1000;
      const availability = hasSchedule
        ? expandAvailability(candidate.availability, scheduleStart, scheduleEnd)
        : [];

      const eligibility = evaluateEligibility(
        {
          id: candidate.workerId as never,
          skills: [job.serviceId],
          verification: isVerificationState(candidate.verificationStatus)
            ? candidate.verificationStatus
            : 'unsubmitted',
          serviceArea: {
            center: { lat: candidate.latitude, lng: candidate.longitude },
            radiusKm: candidate.radiusMeters / 1000,
          },
          availability,
          activeOpportunities: candidate.activeOpportunities,
          maxActiveOpportunities: candidate.maxConcurrentJobs,
        },
        {
          requiredSkill: job.serviceId,
          location: { lat: job.latitude, lng: job.longitude },
          maxDistanceKm: radiusMeters / 1000,
          schedule: hasSchedule
            ? {
                start: new Date(scheduleStart).toISOString() as Instant,
                end: new Date(scheduleEnd).toISOString() as Instant,
              }
            : { start: '1970-01-01T00:00:00.000Z' as Instant, end: '1970-01-01T00:00:00.000Z' as Instant },
        },
        // The SQL bounding box already measured the same great-circle point
        // pair; reuse its distance so ranking and eligibility cannot disagree.
        { distanceKm: () => distanceKm },
      );

      if (!eligibility.eligible) {
        rejected.push({ workerId: candidate.workerId, reasons: eligibility.reasons });
        continue;
      }

      const availabilityFit = hasSchedule
        ? clamp01(
            overlapMinutes(availability, scheduleStart, scheduleEnd) /
              ((scheduleEnd - scheduleStart) / MINUTE_MS),
          )
        : 0;
      rankable.push({ candidate, availabilityFit, distanceKm });
    }

    const ranking = rankCandidates({
      candidates: rankable.map((entry) => ({
        workerId: entry.candidate.workerId as never,
        distanceKm: entry.distanceKm,
        rating: Number(entry.candidate.rating ?? '0'),
        completedJobs: entry.candidate.completedJobs,
        availabilityFit: entry.availabilityFit,
        activeOpportunities: entry.candidate.activeOpportunities,
        maxActiveOpportunities: entry.candidate.maxConcurrentJobs,
      })),
      maxDistanceKm: radiusMeters / 1000,
    });

    if (!ranking.ok) {
      throw new AppError('INVALID_RANKING_INPUT', ranking.error.message, 500);
    }

    const byWorker = new Map(rankable.map((entry) => [entry.candidate.workerId, entry.candidate]));
    const ranked: RankedMatch[] = ranking.value.map((entry, index) => {
      const candidate = byWorker.get(entry.workerId);
      if (candidate === undefined) {
        // `rankCandidates` only returns ids it was given; this is unreachable.
        throw new AppError('INVALID_RANKING_INPUT', 'ranking returned an unknown worker', 500);
      }
      return {
        candidate,
        score: entry.score,
        rank: index + 1,
        reasons: entry.reasons,
      };
    });

    return { ranked, rejected, evaluated: candidates.length };
  }
}
