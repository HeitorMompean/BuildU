import type { WorkerId } from '../common/ids.js';
import type { Instant } from '../common/time.js';

/**
 * Eligibility is deterministic and side-effect free. Geography arrives as
 * coordinates and is measured by a pure distance function; the production
 * ranking call passes the PostGIS distance, tests pass the same maths locally.
 */
export interface GeoPoint {
  readonly lat: number;
  readonly lng: number;
}

export const WORKER_VERIFICATION_STATES = [
  'unsubmitted',
  'pending',
  'verified',
  'rejected',
  'suspended',
] as const;

export type WorkerVerificationState = (typeof WORKER_VERIFICATION_STATES)[number];

export interface ServiceArea {
  readonly center: GeoPoint;
  readonly radiusKm: number;
}

export interface AvailabilityWindow {
  readonly start: Instant;
  readonly end: Instant;
}

export interface WorkerProfile {
  readonly id: WorkerId;
  readonly skills: readonly string[];
  readonly verification: WorkerVerificationState;
  readonly serviceArea?: ServiceArea;
  readonly availability: readonly AvailabilityWindow[];
  readonly activeOpportunities: number;
  readonly maxActiveOpportunities: number;
}

export interface JobRequirement {
  readonly requiredSkill: string;
  readonly location: GeoPoint;
  readonly maxDistanceKm: number;
  readonly schedule: AvailabilityWindow;
}

export type IneligibilityReason =
  | 'not_verified'
  | 'verification_pending'
  | 'suspended'
  | 'missing_skill'
  | 'no_service_area'
  | 'outside_service_area'
  | 'beyond_max_distance'
  | 'schedule_unavailable'
  | 'at_capacity'
  | 'invalid_distance';

export interface EligibilityResult {
  readonly eligible: boolean;
  readonly distanceKm?: number;
  readonly reasons: readonly IneligibilityReason[];
}

export interface EligibilityContext {
  /** Measured distance between two points; defaults to haversine. */
  readonly distanceKm?: (from: GeoPoint, to: GeoPoint) => number;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance; deterministic and dependency free. */
export function haversineKm(from: GeoPoint, to: GeoPoint): number {
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function isValidPoint(point: GeoPoint): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    point.lng >= -180 &&
    point.lng <= 180
  );
}

function covers(window: AvailabilityWindow, schedule: AvailabilityWindow): boolean {
  return (
    Date.parse(window.start) <= Date.parse(schedule.start) &&
    Date.parse(window.end) >= Date.parse(schedule.end)
  );
}

/**
 * Returns every reason a worker is ineligible, not just the first, so an
 * operator can explain an empty opportunity list. The worker is eligible only
 * when `reasons` is empty.
 */
export function evaluateEligibility(
  worker: WorkerProfile,
  job: JobRequirement,
  context: EligibilityContext = {},
): EligibilityResult {
  const reasons: IneligibilityReason[] = [];
  const measure = context.distanceKm ?? haversineKm;

  if (worker.verification === 'suspended') {
    reasons.push('suspended');
  } else if (worker.verification === 'pending' || worker.verification === 'unsubmitted') {
    reasons.push('verification_pending');
  } else if (worker.verification !== 'verified') {
    reasons.push('not_verified');
  }

  if (!worker.skills.includes(job.requiredSkill)) {
    reasons.push('missing_skill');
  }

  if (worker.activeOpportunities >= worker.maxActiveOpportunities || worker.maxActiveOpportunities <= 0) {
    reasons.push('at_capacity');
  }

  if (!worker.availability.some((window) => covers(window, job.schedule))) {
    reasons.push('schedule_unavailable');
  }

  let distanceKm: number | undefined;
  if (worker.serviceArea === undefined) {
    reasons.push('no_service_area');
  } else if (!isValidPoint(worker.serviceArea.center) || !isValidPoint(job.location)) {
    reasons.push('invalid_distance');
  } else {
    distanceKm = measure(worker.serviceArea.center, job.location);
    if (!Number.isFinite(distanceKm) || distanceKm < 0) {
      reasons.push('invalid_distance');
      distanceKm = undefined;
    } else {
      if (distanceKm > worker.serviceArea.radiusKm) reasons.push('outside_service_area');
      if (distanceKm > job.maxDistanceKm) reasons.push('beyond_max_distance');
    }
  }

  const uniqueReasons = [...new Set(reasons)];
  const result: EligibilityResult = {
    eligible: uniqueReasons.length === 0,
    reasons: uniqueReasons,
  };
  return distanceKm === undefined ? result : { ...result, distanceKm };
}
