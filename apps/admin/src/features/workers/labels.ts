// R05-C: display labels for worker verification states.
import type { VerificationStatus } from './filters';

export const VERIFICATION_STATUS_LABELS: Readonly<Record<VerificationStatus, string>> = {
  unsubmitted: 'Not submitted',
  pending: 'Pending review',
  verified: 'Verified',
  rejected: 'Rejected',
  suspended: 'Suspended',
};

export function verificationStatusLabel(status: string): string {
  return VERIFICATION_STATUS_LABELS[status as VerificationStatus] ?? 'Unknown';
}
