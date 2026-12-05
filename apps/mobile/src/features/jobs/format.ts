import type { JobDto, JobStatus, JobsQuery } from './types.js';

const STATUS_LABELS: Readonly<Record<JobStatus, string>> = {
  draft: 'Draft',
  open: 'Open for quotes',
  matching: 'Finding workers',
  awaiting_quote_selection: 'Waiting for you to choose a quote',
  booked: 'Booked',
  closed: 'Completed',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

export function statusLabel(status: JobStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function formatSchedule(schedule: JobDto['schedule']): string {
  const start = new Date(schedule.startAt);
  if (Number.isNaN(start.getTime())) return 'Time to be agreed';
  const date = start.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const time = start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return schedule.flexibility === 'flexible' ? `${date}, around ${time} (flexible)` : `${date}, ${time}`;
}

export function filterSummary(query: JobsQuery): string {
  const parts: string[] = [];
  if (query.status) parts.push(statusLabel(query.status));
  if (query.scheduledAfter) parts.push('scheduled from a chosen date');
  return parts.length > 0 ? `Filtered by ${parts.join(', ')}` : 'All your jobs';
}
