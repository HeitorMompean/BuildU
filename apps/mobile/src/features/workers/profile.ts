/**
 * Pure worker-profile rules shared by the profile screen and its tests.
 * Nothing here performs I/O, and no rule trusts a client-supplied status:
 * verification and eligibility come from the server profile.
 */

import type { Availability, WorkerProfile } from './api.js';

export const MIN_RADIUS_METERS = 1_000;
export const MAX_RADIUS_METERS = 50_000;
export const MAX_WINDOWS = 21;
export const DISPLAY_NAME_MAX = 80;
export const BIO_MAX = 1_000;

export type FieldErrors = Readonly<Record<string, string>>;

export interface ProfileDraft {
  readonly displayName: string;
  readonly bio: string;
  readonly skillIds: readonly string[];
}

export interface ServiceAreaDraft {
  readonly latitude: string;
  readonly longitude: string;
  readonly radiusMeters: string;
}

export interface AvailabilityWindowDraft {
  readonly dayOfWeek: number;
  readonly startMinute: string;
  readonly endMinute: string;
}

export interface AvailabilityDraft {
  readonly timezone: string;
  readonly windows: readonly AvailabilityWindowDraft[];
}

const MINUTES_PER_DAY = 24 * 60;

export function validateProfileDraft(draft: ProfileDraft): FieldErrors {
  const errors: Record<string, string> = {};
  const name = draft.displayName.trim();
  if (name.length < 2) errors['displayName'] = 'Enter the name customers will see.';
  if (name.length > DISPLAY_NAME_MAX) {
    errors['displayName'] = `Keep the name under ${DISPLAY_NAME_MAX} characters.`;
  }
  if (draft.bio.length > BIO_MAX) {
    errors['bio'] = `Keep the introduction under ${BIO_MAX} characters.`;
  }
  if (draft.skillIds.length === 0) {
    errors['skillIds'] = 'Choose at least one service you offer.';
  }
  return errors;
}

export function parseCoordinate(raw: string, bound: number): number | null {
  const trimmed = raw.trim();
  if (!/^-?\d{1,3}(\.\d{1,6})?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || Math.abs(value) > bound) return null;
  return value;
}

export function validateServiceAreaDraft(draft: ServiceAreaDraft): FieldErrors {
  const errors: Record<string, string> = {};
  if (parseCoordinate(draft.latitude, 90) === null) {
    errors['latitude'] = 'Enter a latitude between -90 and 90.';
  }
  if (parseCoordinate(draft.longitude, 180) === null) {
    errors['longitude'] = 'Enter a longitude between -180 and 180.';
  }
  if (!/^\d{1,6}$/.test(draft.radiusMeters.trim())) {
    errors['radiusMeters'] = 'Enter the radius in whole metres.';
  } else {
    const radius = Number(draft.radiusMeters);
    if (radius < MIN_RADIUS_METERS || radius > MAX_RADIUS_METERS) {
      errors['radiusMeters'] = `Choose a radius between ${MIN_RADIUS_METERS} m and ${MAX_RADIUS_METERS} m.`;
    }
  }
  return errors;
}

export function validateAvailabilityDraft(draft: AvailabilityDraft): FieldErrors {
  const errors: Record<string, string> = {};
  if (draft.timezone.trim().length === 0) errors['timezone'] = 'Set your timezone.';
  if (draft.windows.length > MAX_WINDOWS) {
    errors['windows'] = `Keep at most ${MAX_WINDOWS} availability windows.`;
    return errors;
  }

  const parsed: { day: number; start: number; end: number }[] = [];
  for (const [index, window] of draft.windows.entries()) {
    if (!Number.isInteger(window.dayOfWeek) || window.dayOfWeek < 0 || window.dayOfWeek > 6) {
      errors[`windows.${index}.dayOfWeek`] = 'Choose a day from Sunday to Saturday.';
      continue;
    }
    const start = windowMinutes(window.startMinute);
    const end = windowMinutes(window.endMinute);
    if (start === null || start < 0 || start >= MINUTES_PER_DAY) {
      errors[`windows.${index}.startMinute`] = 'Start must be between 00:00 and 23:59.';
      continue;
    }
    if (end === null || end <= 0 || end > MINUTES_PER_DAY) {
      errors[`windows.${index}.endMinute`] = 'End must be after the start, up to midnight.';
      continue;
    }
    if (end <= start) {
      errors[`windows.${index}.endMinute`] = 'End must be after the start.';
      continue;
    }
    parsed.push({ day: window.dayOfWeek, start, end });
  }

  const byDay = new Map<number, { start: number; end: number }[]>();
  for (const window of parsed) {
    const list = byDay.get(window.day) ?? [];
    list.push({ start: window.start, end: window.end });
    byDay.set(window.day, list);
  }
  for (const [day, windows] of byDay) {
    const sorted = [...windows].sort((a, b) => a.start - b.start);
    for (let index = 1; index < sorted.length; index += 1) {
      const previous = sorted[index - 1];
      const current = sorted[index];
      if (previous && current && current.start < previous.end) {
        errors[`windows.day.${day}`] = 'Availability windows on a day cannot overlap.';
      }
    }
  }
  return errors;
}

export function hasErrors(errors: FieldErrors): boolean {
  return Object.keys(errors).length > 0;
}

export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/**
 * Accepts either an HH:MM operator input or raw minutes; both appear in drafts
 * depending on whether the value came from a form field or the API.
 */
function windowMinutes(raw: string): number | null {
  const trimmed = raw.trim();
  if (/^\d{1,2}:\d{2}$/.test(trimmed)) return parseTimeOfDay(trimmed);
  if (/^\d{1,4}$/.test(trimmed)) {
    const minutes = Number(trimmed);
    return minutes >= 0 && minutes <= MINUTES_PER_DAY ? minutes : null;
  }
  return null;
}

/** Parses an HH:MM operator input into minutes after midnight. */
export function parseTimeOfDay(raw: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59) return null;
  const total = hours * 60 + minutes;
  if (total < 0 || total > MINUTES_PER_DAY) return null;
  return total;
}

export interface Eligibility {
  /** Only a verified worker may receive and accept opportunities. */
  readonly canReceiveOpportunities: boolean;
  readonly reason: string | null;
}

export function workerEligibility(profile: WorkerProfile): Eligibility {
  if (profile.verificationStatus !== 'verified') {
    return {
      canReceiveOpportunities: false,
      reason:
        profile.verificationStatus === 'pending'
          ? 'Verification is still being reviewed.'
          : 'Verify your worker account before accepting work.',
    };
  }
  if (profile.serviceArea === null) {
    return { canReceiveOpportunities: false, reason: 'Set a service area to receive work.' };
  }
  return { canReceiveOpportunities: true, reason: null };
}

export function availabilitySummary(availability: Availability): string {
  if (availability.windows.length === 0) return 'No availability set';
  const days = new Set(availability.windows.map((window) => window.dayOfWeek));
  return `${availability.windows.length} window${availability.windows.length === 1 ? '' : 's'} across ${days.size} day${days.size === 1 ? '' : 's'}`;
}
