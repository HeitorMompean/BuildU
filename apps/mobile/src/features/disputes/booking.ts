/**
 * Read-side booking lookup for the review/dispute entry points (R09-C).
 *
 * `features/bookings/**` and the bookings list screen are outside this
 * assignment's lease, so the one read these entry points need lives here.
 * Only the fields that decide local gating are typed; the server stays the
 * authority on eligibility, the window and ownership.
 */
export interface BookingSummaryDto {
  readonly id: string;
  readonly status: string;
}

export class BookingApiError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super(code);
    this.name = 'BookingApiError';
  }
}

export interface BookingsClient {
  getBooking(id: string): Promise<BookingSummaryDto>;
}

export function createBookingsClient(options: {
  readonly baseUrl: string;
  readonly getToken: () => string | null;
  readonly fetchImpl?: typeof fetch;
}): BookingsClient {
  return {
    async getBooking(id) {
      const fetchImpl = options.fetchImpl ?? fetch;
      const token = options.getToken();
      const response = await fetchImpl(`${options.baseUrl}/v1/bookings/${encodeURIComponent(id)}`, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!response.ok) throw new BookingApiError(await codeFrom(response), response.status);
      const body = (await response.json()) as { id?: unknown; status?: unknown };
      return {
        id: typeof body.id === 'string' ? body.id : id,
        status: typeof body.status === 'string' ? body.status : '',
      };
    },
  };
}

export type BookingLoad =
  | { readonly ok: true; readonly booking: BookingSummaryDto }
  | { readonly ok: false; readonly code: string | null };

/** A failed read never blocks the page; it only withholds the local gate. */
export async function loadBooking(client: BookingsClient, id: string): Promise<BookingLoad> {
  try {
    return { ok: true, booking: await client.getBooking(id) };
  } catch (error) {
    return { ok: false, code: error instanceof BookingApiError ? error.code : null };
  }
}

const SAFE_MESSAGES: Record<string, string> = {
  BOOKING_NOT_FOUND: 'This booking could not be found.',
  FORBIDDEN: 'Only the customer or worker on this booking can open it.',
  NOT_IMPLEMENTED: 'Booking details are not available yet.',
};

export function bookingLoadMessage(code: string | null): string {
  if (!code) return 'The booking could not be loaded. Check your connection and try again.';
  return SAFE_MESSAGES[code] ?? 'The booking could not be loaded. Try again.';
}

async function codeFrom(response: { json: () => Promise<unknown> }): Promise<string> {
  try {
    const body = (await response.json()) as { code?: unknown };
    if (typeof body.code === 'string' && /^[A-Z0-9_]{3,64}$/.test(body.code)) return body.code;
  } catch {
    // A non-JSON error body carries no safe code.
  }
  return 'BOOKING_LOAD_FAILED';
}
