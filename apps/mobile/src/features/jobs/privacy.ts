import type { JobDto, JobLocationDto, JobSummaryDto } from './types.js';

/**
 * Exact coordinates and the street address are only present in the response
 * when the API authorized them; the client never reconstructs them.
 */
export function hasExactLocation(location: JobLocationDto): boolean {
  return location.exact && location.latitude !== null && location.longitude !== null;
}

export function locationText(location: JobLocationDto): string {
  if (hasExactLocation(location)) {
    const parts = [
      location.addressLine1,
      location.addressLine2,
      location.city,
      location.postcode,
    ].filter((part): part is string => typeof part === 'string' && part.length > 0);
    if (parts.length > 0) return parts.join(', ');
    return `${location.latitude}, ${location.longitude}`;
  }
  const radiusKm = Math.max(1, Math.round(location.radiusMeters / 1000));
  const area = location.city ?? 'the agreed area';
  return `Approximate area: about ${radiusKm} km around ${area}`;
}

/**
 * Analytics/log payload for a job. Built by allow-list, so a future response
 * field cannot leak an address, description, or coordinate into telemetry.
 */
export interface JobTelemetry {
  readonly jobId: string;
  readonly status: JobDto['status'];
  readonly serviceId: string;
  readonly version: number;
  readonly hasExactLocation: boolean;
}

export function jobTelemetry(job: JobDto | JobSummaryDto): JobTelemetry {
  return {
    jobId: job.id,
    status: job.status,
    serviceId: job.serviceId,
    version: job.version,
    hasExactLocation: job.location.exact,
  };
}

/** What may be written to a log line about a location choice. */
export function locationTelemetry(location: JobLocationDto): { readonly exact: boolean; readonly radiusMeters: number } {
  return { exact: location.exact, radiusMeters: location.radiusMeters };
}
