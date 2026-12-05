// R05-C: display labels for account statuses.
import type { UserStatus } from './filters';

export const USER_STATUS_LABELS: Readonly<Record<UserStatus, string>> = {
  active: 'Active',
  suspended: 'Suspended',
  deletion_requested: 'Deletion requested',
};

export function userStatusLabel(status: string): string {
  return USER_STATUS_LABELS[status as UserStatus] ?? 'Unknown';
}
