import { formatMoney } from '../quotes/money.js';

import type { Booking } from './api.js';

export const BOOKING_STATUS_LABELS: Readonly<Record<Booking['status'], string>> = {
  pending_payment: 'Awaiting payment',
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export function bookingScheduleLabel(booking: Pick<Booking, 'scheduledStartAt' | 'scheduledEndAt'>): string {
  const start = new Date(booking.scheduledStartAt);
  if (Number.isNaN(start.getTime())) return 'Schedule to be confirmed';
  const date = start.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const startTime = start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (booking.scheduledEndAt === null) return `${date} at ${startTime}`;
  const end = new Date(booking.scheduledEndAt);
  if (Number.isNaN(end.getTime())) return `${date} at ${startTime}`;
  const endTime = end.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `${date}, ${startTime}–${endTime}`;
}

export function bookingTotalLabel(booking: Pick<Booking, 'total'>): string {
  return formatMoney(booking.total);
}

export function bookingTimeline(booking: Booking): string {
  const parts: string[] = [];
  if (booking.startedAt) parts.push('Started');
  if (booking.completedAt) parts.push('Completed');
  if (booking.cancelledAt) parts.push('Cancelled');
  return parts.length === 0 ? 'Not started yet' : parts.join(' · ');
}
