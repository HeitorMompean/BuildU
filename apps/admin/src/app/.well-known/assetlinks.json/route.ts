import { NextResponse } from 'next/server';
import { adminConfig } from '../../../server/config';
import { buildAssetLinks } from '../../../server/links';

export const dynamic = 'force-static';

export function GET(): Response {
  const document = buildAssetLinks(adminConfig);
  if (!document) return new NextResponse('Not found', { status: 404 });
  const body = [document];
  return NextResponse.json(body, {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
  });
}
