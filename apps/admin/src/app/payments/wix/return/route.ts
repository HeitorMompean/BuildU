export const dynamic = 'force-static';

/**
 * Payment gate: this page only reports that the browser returned from the
 * provider. A browser return never proves payment; the booking is updated by
 * the provider's signed event only.
 */
export function GET(): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Payment status</title></head>
<body style="font-family:system-ui;margin:2rem;line-height:1.5">
<h1>Payment status</h1>
<p>We received your return from the payment provider.</p>
<p>Your booking is updated only after the payment is confirmed. This page does not mark a payment as paid.</p>
</body></html>`;
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
