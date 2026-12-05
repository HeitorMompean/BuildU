// R05-C: privacy-safe projection of an admin job for rendering.
//
// The admin job contract returns an approximate area point and no address or
// description. This module keeps that property true even if the payload grows
// later: rows are built from an explicit allowlist, and the area is rounded to
// roughly a 1 km grid rather than echoing the API's point verbatim.
import type { AdminJob } from './api';

/** Fields the job list/detail may render. Nothing else is copied through. */
export const JOB_ROW_FIELDS = [
  'id',
  'title',
  'status',
  'area',
  'scheduledStart',
  'createdAt',
] as const;

export interface JobRow {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly area: string;
  readonly scheduledStart: string;
  readonly createdAt: string;
}

/** Two decimal places is ~1.1 km at the equator: an area, not an address. */
export function formatApproximateArea(
  area: { readonly latitude?: number; readonly longitude?: number } | null | undefined,
): string {
  const latitude = area?.latitude;
  const longitude = area?.longitude;
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return 'Area unavailable';
  }
  return `Approx. ${latitude.toFixed(2)}, ${longitude.toFixed(2)}`;
}

export function toJobRow(job: AdminJob): JobRow {
  return {
    id: job.id,
    title: job.title,
    status: job.status,
    area: formatApproximateArea(job.area),
    scheduledStart: job.schedule.startAt,
    createdAt: job.createdAt,
  };
}
