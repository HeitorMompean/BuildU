// R05-C: display labels for job states.
import type { JobStatus } from './filters';

export const JOB_STATUS_LABELS: Readonly<Record<JobStatus, string>> = {
  draft: 'Draft',
  open: 'Open',
  matching: 'Matching',
  awaiting_quote_selection: 'Awaiting quote selection',
  booked: 'Booked',
  closed: 'Closed',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

export function jobStatusLabel(status: string): string {
  return JOB_STATUS_LABELS[status as JobStatus] ?? 'Unknown';
}
