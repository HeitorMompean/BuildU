// R07-C: display labels for media states, purposes and content types.
import type { MediaPurpose, MediaStatus } from './filters';

export const MEDIA_STATUS_LABELS: Readonly<Record<MediaStatus, string>> = {
  quarantine: 'Quarantine',
  processing: 'Processing',
  ready: 'Ready',
  rejected: 'Rejected',
  deleted: 'Deleted',
};

export const MEDIA_PURPOSE_LABELS: Readonly<Record<MediaPurpose, string>> = {
  job_photo: 'Job photo',
  worker_document: 'Worker document',
  dispute_evidence: 'Dispute evidence',
};

export function mediaStatusLabel(status: string): string {
  return MEDIA_STATUS_LABELS[status as MediaStatus] ?? 'Unknown';
}

export function mediaPurposeLabel(purpose: string): string {
  return MEDIA_PURPOSE_LABELS[purpose as MediaPurpose] ?? 'Unknown';
}

/** Only a processed asset may be approved; raw bytes are never promoted. */
export function canApprove(status: string): boolean {
  return status === 'ready';
}

/** Rejection is possible for anything an operator can still see. */
export function canReject(status: string): boolean {
  return status !== 'deleted' && status !== 'rejected';
}
