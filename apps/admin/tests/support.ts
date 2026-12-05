// R05-C test support: an injected fetch that records the exact request.
export interface CapturedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: string | null;
}

export interface FetchSpy {
  readonly fetchImpl: typeof fetch;
  readonly calls: CapturedRequest[];
}

export function spyFetch(respond: (request: CapturedRequest) => Response): FetchSpy {
  const calls: CapturedRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request: CapturedRequest = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? init.body : null,
    };
    calls.push(request);
    return respond(request);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export const API = { baseUrl: 'https://api.example.com', token: 'admin-token' } as const;
