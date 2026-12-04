import { adminConfig, identityConfigured } from '../../../../server/config';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  const ready = identityConfigured(adminConfig) && Boolean(adminConfig.apiBaseUrl);
  return Response.json(
    { status: ready ? 'ready' : 'not-ready' },
    { status: ready ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
