/**
 * Opportunity presentation and decision rules.
 *
 * Location privacy: `OpportunityJobDto.approximateArea` is already coarse and
 * the exact address is never sent before assignment, so this module only ever
 * shows a rounded area and a distance — never raw coordinates at full
 * precision and never an address.
 */

import type { Opportunity } from './api.js';

export type OpportunityDecision = 'accept' | 'decline' | 'expired' | 'decided';

export const OPPORTUNITY_STATUS_LABELS: Readonly<Record<Opportunity['status'], string>> = {
  open: 'Open',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'Expired',
  withdrawn: 'Withdrawn',
};

export function isExpired(opportunity: Pick<Opportunity, 'expiresAt'>, now: number): boolean {
  return Date.parse(opportunity.expiresAt) <= now;
}

export function decisionFor(opportunity: Opportunity, now: number): OpportunityDecision {
  if (opportunity.status !== 'open') return 'decided';
  if (isExpired(opportunity, now)) return 'expired';
  return 'accept';
}

export function canDecide(opportunity: Opportunity, now: number): boolean {
  return decisionFor(opportunity, now) === 'accept';
}

/** One decimal place is roughly 11 km — deliberately coarse. */
export function coarseAreaLabel(point: { readonly latitude: number; readonly longitude: number }): string {
  const latitude = point.latitude.toFixed(1);
  const longitude = point.longitude.toFixed(1);
  return `Approx. ${latitude}, ${longitude}`;
}

export function distanceLabel(distanceMeters: number): string {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return 'Distance unavailable';
  if (distanceMeters < 1_000) return `${Math.round(distanceMeters)} m away`;
  return `${(distanceMeters / 1_000).toFixed(1)} km away`;
}

export function remainingLabel(expiresAt: string, now: number): string {
  const remaining = Date.parse(expiresAt) - now;
  if (!Number.isFinite(remaining) || remaining <= 0) return 'Expired';
  const minutes = Math.ceil(remaining / 60_000);
  if (minutes < 60) return `${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h left` : `${hours} h ${rest} min left`;
}

export function scheduleLabel(startAt: string, endAt: string | null): string {
  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) return 'Schedule to be agreed';
  const date = start.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const time = start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (endAt === null) return `${date} at ${time}`;
  const end = new Date(endAt);
  if (Number.isNaN(end.getTime())) return `${date} at ${time}`;
  const endTime = end.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `${date}, ${time}–${endTime}`;
}

/**
 * Accepting opens a quote window; the response carries the deadline, and the
 * screen navigates to quote creation with that job.
 */
export function quoteDeadlineLabel(quoteDeadlineAt: string): string {
  const deadline = new Date(quoteDeadlineAt);
  if (Number.isNaN(deadline.getTime())) return 'Submit your quote soon';
  return `Submit your quote by ${deadline.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}
