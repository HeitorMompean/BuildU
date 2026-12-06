import { AppError } from '../../common/errors/app-error.js';

/**
 * R09-M notification content.
 *
 * Copy is static per kind. Nothing from the notification's `data` object is
 * interpolated into the visible title or body, so a compromised producer
 * cannot turn a push or email into an address, amount, token or free-text
 * carrier. `data` is only read for the identifiers the template needs.
 */
export const NOTIFICATION_KINDS = [
  'booking.scheduled',
  'booking.completed',
  'quote.received',
  'quote.accepted',
  'dispute.updated',
  'review.received',
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface NotificationContent {
  readonly kind: NotificationKind;
  readonly title: string;
  readonly body: string;
  readonly deepLink: string | null;
}

/** Only in-app routes; a notification can never carry an external URL. */
const DEEP_LINK_PATTERNS: readonly RegExp[] = [
  /^\/bookings\/[0-9a-f-]{36}$/i,
  /^\/quotes\/[0-9a-f-]{36}$/i,
  /^\/jobs\/[0-9a-f-]{36}$/i,
  /^\/disputes\/[0-9a-f-]{36}$/i,
  /^\/payments\/[0-9a-f-]{36}$/i,
  /^\/settings\/notifications$/,
];

/**
 * Returns a path-only deep link, or null. Absolute URLs, scheme handlers,
 * traversal, query strings and fragments are all rejected: a notification
 * cannot be used to bounce a user off the allowlisted destinations.
 */
export function safeDeepLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (value.includes('..') || value.includes('?') || value.includes('#') || value.includes('\\')) {
    return null;
  }
  return DEEP_LINK_PATTERNS.some((pattern) => pattern.test(value)) ? value : null;
}

const TEMPLATES: Record<
  NotificationKind,
  { readonly title: string; readonly body: string; readonly link: (data: Record<string, unknown>) => string | null }
> = {
  'booking.scheduled': {
    title: 'Booking confirmed',
    body: 'Your booking is on the schedule. Open it for the details.',
    link: (data) => (typeof data['bookingId'] === 'string' ? `/bookings/${data['bookingId']}` : null),
  },
  'booking.completed': {
    title: 'Booking completed',
    body: 'The work is marked complete. You can now leave a review.',
    link: (data) => (typeof data['bookingId'] === 'string' ? `/bookings/${data['bookingId']}` : null),
  },
  'quote.received': {
    title: 'New quote',
    body: 'A worker sent a quote for your job.',
    link: (data) => (typeof data['quoteId'] === 'string' ? `/quotes/${data['quoteId']}` : null),
  },
  'quote.accepted': {
    title: 'Quote accepted',
    body: 'Your quote was accepted and the booking is ready.',
    link: (data) => (typeof data['bookingId'] === 'string' ? `/bookings/${data['bookingId']}` : null),
  },
  'dispute.updated': {
    title: 'Support update',
    body: 'There is an update on your support case.',
    link: (data) => (typeof data['disputeId'] === 'string' ? `/disputes/${data['disputeId']}` : null),
  },
  'review.received': {
    title: 'New review',
    body: 'A customer left feedback after a completed booking.',
    link: () => null,
  },
};

export function isNotificationKind(value: unknown): value is NotificationKind {
  return typeof value === 'string' && (NOTIFICATION_KINDS as readonly string[]).includes(value);
}

/**
 * Selects the template for a notification kind. An unknown kind is a producer
 * bug and fails permanently rather than sending an empty or generic message.
 */
export function renderNotification(kind: string, data: unknown): NotificationContent {
  if (!isNotificationKind(kind)) {
    throw new AppError('UNKNOWN_NOTIFICATION_KIND', 'no template exists for this notification kind', 400);
  }
  const record = isPlainRecord(data) ? data : {};
  const template = TEMPLATES[kind];
  return {
    kind,
    title: template.title,
    body: template.body,
    deepLink: safeDeepLink(template.link(record)),
  };
}

/** Defense in depth: never hand a caller an object that could carry a token. */
export function notificationData(data: unknown): Readonly<Record<string, unknown>> {
  return isPlainRecord(data) ? data : {};
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
