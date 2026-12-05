import { NextResponse } from 'next/server';
import { adminConfig, identityConfigured } from '../../../../server/config';
import { getSession } from '../../../../server/session';
import { BffError, forwardBff } from '../../../../server/api';

export const dynamic = 'force-dynamic';

async function handle(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  if (!identityConfigured(adminConfig) || !adminConfig.apiBaseUrl) {
    return NextResponse.json({ error: 'BFF_UNAVAILABLE' }, { status: 503 });
  }

  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401 });

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const origin = request.headers.get('origin');
    const allowed = adminConfig.adminOrigin;
    if (!origin || !allowed || origin !== allowed) {
      return NextResponse.json({ error: 'CSRF_REJECTED' }, { status: 403 });
    }
  }

  const { path } = await context.params;
  try {
    return await forwardBff({
      request,
      session,
      apiBaseUrl: adminConfig.apiBaseUrl,
      path,
    });
  } catch (error) {
    if (error instanceof BffError) {
      return NextResponse.json({ error: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: 'BFF_UPSTREAM_FAILED' }, { status: 502 });
  }
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
