import { NextResponse } from 'next/server';
import { adminConfig } from '../../../server/config';
import { buildAppleAppSiteAssociation } from '../../../server/links';

export const dynamic = 'force-static';

export function GET(): Response {
  const document = buildAppleAppSiteAssociation(adminConfig);
  if (!document) return new NextResponse('Not found', { status: 404 });
  return NextResponse.json(document, {
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
}
