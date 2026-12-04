export const dynamic = 'force-static';

/**
 * Fallback for links opened without the app installed. It exposes no mobile
 * identifiers, tokens, or payment state.
 */
export function GET(): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Home Services</title></head>
<body style="font-family:system-ui;margin:2rem;line-height:1.5">
<h1>Home Services</h1>
<p>Open this link on a device with the Home Services app installed.</p>
<p>If the app is not installed, continue in your mobile browser.</p>
</body></html>`;
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
