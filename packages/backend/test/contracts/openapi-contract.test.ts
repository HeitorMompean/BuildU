// R04-G contract tests over the generated OpenAPI document.
//
// The document is generated from the tsc build (`node apps/api/dist/.../openapi.js`)
// because Nest needs decorator metadata, which the vitest/esbuild pipeline does
// not emit. These tests therefore assert the committed contract rather than
// regenerating it inside vitest; the regeneration diff is a separate build check.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SPEC_URL = new URL(
  '../../../../packages/api-client/openapi/openapi.json',
  import.meta.url,
);
const raw = readFileSync(SPEC_URL, 'utf8');
const spec = JSON.parse(raw) as {
  openapi: string;
  info: { title: string };
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, JsonSchema> };
};

interface Operation {
  operationId?: string;
  parameters?: Array<{ name: string; in: string; required?: boolean }>;
  security?: Array<Record<string, string[]>>;
  responses?: Record<string, { content?: Record<string, { schema?: { $ref?: string } }> }>;
  'x-auth'?: string;
  'x-ownership'?: string;
  'x-permissions'?: string[];
}

interface JsonSchema {
  type?: string;
  properties?: Record<string, JsonSchema>;
  pattern?: string;
  required?: string[];
}

const EXPECTED_PATHS = [
  '/health/live',
  '/health/ready',
  '/v1/admin/audit',
  '/v1/admin/disputes',
  '/v1/admin/disputes/{id}',
  '/v1/admin/disputes/{id}/resolution',
  '/v1/admin/jobs',
  '/v1/admin/jobs/{id}',
  '/v1/admin/media',
  '/v1/admin/media/{id}/moderation',
  '/v1/admin/quotes',
  '/v1/admin/quotes/{id}',
  '/v1/admin/reviews',
  '/v1/admin/reviews/{id}/moderation',
  '/v1/admin/users',
  '/v1/admin/users/{id}',
  '/v1/admin/workers',
  '/v1/admin/workers/{id}',
  '/v1/admin/workers/{id}/verification',
  '/v1/bookings',
  '/v1/bookings/{id}',
  '/v1/bookings/{id}/cancel',
  '/v1/bookings/{id}/complete',
  '/v1/bookings/{id}/disputes',
  '/v1/bookings/{id}/review',
  '/v1/bookings/{id}/start',
  '/v1/catalog/categories',
  '/v1/catalog/services',
  '/v1/catalog/services/{id}',
  '/v1/disputes/{id}',
  '/v1/jobs',
  '/v1/jobs/{id}',
  '/v1/jobs/{id}/cancel',
  '/v1/jobs/{id}/quotes',
  '/v1/me',
  '/v1/me/consents',
  '/v1/media/uploads',
  '/v1/media/{id}/complete',
  '/v1/media/{id}/download',
  '/v1/notification-devices/{id}',
  '/v1/notification-preferences',
  '/v1/quotes/{id}',
  '/v1/quotes/{id}/accept',
  '/v1/quotes/{id}/reject',
  '/v1/quotes/{id}/withdraw',
  '/v1/worker/availability',
  '/v1/worker/jobs/{jobId}/quotes',
  '/v1/worker/opportunities',
  '/v1/worker/opportunities/{id}/accept',
  '/v1/worker/opportunities/{id}/decline',
  '/v1/worker/profile',
  '/v1/worker/service-area',
  '/v1/workers/{id}/reviews',
].sort();

const PUBLIC_PATHS = new Set([
  '/v1/catalog/categories',
  '/v1/catalog/services',
  '/v1/catalog/services/{id}',
  '/v1/workers/{id}/reviews',
]);

function operations(): Array<{ path: string; method: string; op: Operation }> {
  return Object.entries(spec.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, op]) => ({ path, method, op })),
  );
}

describe('OpenAPI document', () => {
  it('is OpenAPI 3 with the expected title', () => {
    expect(spec.openapi).toMatch(/^3\./);
    expect(spec.info.title).toBe('Home Services API');
  });

  it('exposes exactly the Round 4 non-payment surface (no payments/webhooks/payouts/ledger)', () => {
    expect(Object.keys(spec.paths).sort()).toEqual(EXPECTED_PATHS);
    const forbidden = Object.keys(spec.paths).filter((path) =>
      /\/(payments|payouts|ledger|webhooks)\b/.test(path),
    );
    expect(forbidden).toEqual([]);
  });

  it('gives every documented operation a unique camelCase operationId', () => {
    const ids = operations()
      .filter(({ path }) => path.startsWith('/v1/'))
      .map(({ op }) => op.operationId);
    expect(ids.every((id) => typeof id === 'string' && /^[a-z][A-Za-z0-9]*$/.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('marks only catalog reads and public worker reviews as unauthenticated', () => {
    for (const { path, op } of operations()) {
      if (path.startsWith('/health/')) continue;
      const isPublic = PUBLIC_PATHS.has(path) && op['x-auth'] === 'public';
      expect(op['x-auth']).toBe(isPublic ? 'public' : 'bearer');
    }
  });

  it('requires the Idempotency-Key header on every POST/PUT/DELETE /v1 route', () => {
    for (const { path, method, op } of operations()) {
      if (!path.startsWith('/v1/')) continue;
      if (!['post', 'put', 'delete'].includes(method)) continue;
      const key = (op.parameters ?? []).find(
        (parameter) => parameter.name === 'Idempotency-Key' && parameter.in === 'header',
      );
      expect(key, `${method.toUpperCase()} ${path}`).toBeDefined();
      expect(key?.required).toBe(true);
    }
  });

  it('documents the stable error envelope on authenticated routes', () => {
    for (const { op } of operations()) {
      if (op['x-auth'] !== 'bearer') continue;
      expect(op.responses?.['401']?.content?.['application/json']?.schema?.$ref).toBe(
        '#/components/schemas/ApiErrorDto',
      );
    }
  });

  it('gives admin routes explicit permissions and admin ownership', () => {
    for (const { path, op } of operations()) {
      if (!path.startsWith('/v1/admin/')) continue;
      expect(op['x-ownership']).toBe('admin');
      expect(op['x-permissions']?.length ?? 0).toBeGreaterThan(0);
    }
  });

  it('uses string minor units for money', () => {
    const money = spec.components.schemas.MoneyDto;
    expect(money?.properties?.amountMinor?.type).toBe('string');
    expect(money?.properties?.amountMinor?.pattern).toBe('^-?\\d{1,15}$');
    expect(money?.properties?.currency?.pattern).toBe('^[A-Z]{3}$');
  });

  it('serializes deterministically (stable formatting round-trip)', () => {
    expect(`${JSON.stringify(spec, null, 2)}\n`).toBe(raw);
  });
});
