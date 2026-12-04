import type { AdminSession } from './auth';

/**
 * Only documented, non-payment admin resources may be proxied. Payment and
 * payout contracts are reserved for Round 14 and stay unreachable here.
 */
const ALLOWED_PREFIXES = [
  '/v1/identity',
  '/v1/users',
  '/v1/workers',
  '/v1/jobs',
  '/v1/quotes',
  '/v1/bookings',
  '/v1/media',
  '/v1/reviews',
  '/v1/disputes',
  '/v1/notifications',
  '/v1/operations',
  '/v1/audit',
] as const;

const ALLOWED_METHODS = ['GET', 'POST', 'PATCH'] as const;

export function isAllowedBffRequest(method: string, pathname: string): boolean {
  if (!ALLOWED_METHODS.includes(method as (typeof ALLOWED_METHODS)[number])) return false;
  if (!pathname.startsWith('/') || pathname.includes('..') || pathname.includes('//')) return false;
  return ALLOWED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function bffDestination(baseUrl: string, path: readonly string[], search: string): URL {
  const target = new URL(baseUrl);
  const suffix = path.map((part) => encodeURIComponent(part)).join('/');
  target.pathname = `/v1/${suffix}`;
  target.search = search;
  return target;
}

export class BffError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = 'BffError';
  }
}

export async function forwardBff(input: {
  request: Request;
  session: AdminSession;
  apiBaseUrl: string;
  path: readonly string[];
  fetchImpl?: typeof fetch;
}): Promise<Response> {
  const requestUrl = new URL(input.request.url);
  const apiPath = `/v1/${input.path.map((part) => encodeURIComponent(part)).join('/')}`;
  if (!isAllowedBffRequest(input.request.method, apiPath)) {
    throw new BffError(404, 'BFF_NOT_ALLOWED');
  }
  const target = bffDestination(input.apiBaseUrl, input.path, requestUrl.search);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${input.session.accessToken}`,
    Accept: 'application/json',
  };
  const contentType = input.request.headers.get('content-type');
  if (contentType) headers['Content-Type'] = contentType;

  const init: RequestInit = {
    method: input.request.method,
    headers,
    redirect: 'manual',
  };
  if (input.request.method !== 'GET' && input.request.method !== 'HEAD') {
    init.body = await input.request.text();
  }
  const upstream = await (input.fetchImpl ?? fetch)(target, init);

  const responseHeaders = new Headers({
    'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
    'Cache-Control': 'no-store',
  });
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
