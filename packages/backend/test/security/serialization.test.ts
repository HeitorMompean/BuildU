import { describe, expect, it } from 'vitest';

import { AppError } from '../../src/common/errors/app-error.js';
import { AuditService } from '../../src/modules/audit/audit.service.js';
import { MediaProcessingError, processImage } from '../../src/modules/media/media-processor.js';
import type { MediaRepository } from '../../src/modules/media/media.repository.js';
import { MediaService } from '../../src/modules/media/media.service.js';
import { QuotesService } from '../../src/modules/quotes/quotes.service.js';
import type { QuotesRepository } from '../../src/modules/quotes/quotes.repository.js';
import { InMemoryStorage } from '../../src/providers/storage/in-memory-storage.js';
import type { CreateQuoteDto } from '../../src/modules/quotes/dto/quotes.dto.js';
import { buildPng } from './fixtures.js';
import {
  IDS,
  admin,
  customer,
  expectRejected,
  fakeDatabase,
  partialRepository,
  worker,
} from './harness.js';

const UNSAFE =
  /\b(select\s+[\s\S]*\s+from\s+\w|insert\s+into|update\s+\w+\s+set|delete\s+from|pg_|postgres|duplicate key value|violates|syntax error|password|bearer\s+[a-z0-9]{10,}|eyJ[a-z0-9_-]{8,}\.)/i;

/** What a client would receive: own enumerable properties, plus message. */
function clientPayload(error: unknown): Record<string, unknown> {
  if (typeof error !== 'object' || error === null) return { value: String(error) };
  const record = error as Record<string, unknown>;
  const payload: Record<string, unknown> = {};
  for (const key of Object.keys(record)) payload[key] = record[key];
  payload['message'] = record['message'];
  return payload;
}

function expectSafe(error: unknown): void {
  const payload = clientPayload(error);
  const serialized = JSON.stringify(payload);
  expect(serialized).not.toMatch(UNSAFE);
  expect(serialized).not.toMatch(/at\s+[A-Za-z].*\(.*:\d+:\d+\)/);
  expect(payload['stack']).toBeUndefined();
  expect(payload['details']).toBeUndefined();
  if (error instanceof AppError) {
    expect(error.status).toBeGreaterThanOrEqual(400);
  }
}

const QUOTE_BODY: CreateQuoteDto = {
  lineItems: [{ description: 'Labour', quantity: 1, unitAmountMinor: '-5' }],
  validUntil: '2026-02-02T08:00:00.000Z',
};

function quotesService(
  overrides: Partial<Record<keyof QuotesRepository, unknown>> = {},
): QuotesService {
  const repo = partialRepository<QuotesRepository>(overrides, 'quotesRepository');
  return new QuotesService(repo, new AuditService(), fakeDatabase().db);
}

function mediaService(
  overrides: Partial<Record<keyof MediaRepository, unknown>> = {},
): MediaService {
  return new MediaService(
    partialRepository<MediaRepository>(overrides, 'mediaRepository'),
    new InMemoryStorage(),
    new AuditService(),
    fakeDatabase().db,
    () => new Date('2026-06-01T12:00:00.000Z'),
  );
}

describe('serialization/error-envelope', () => {
  it('returns a stable code and a short message for every service denial', async () => {
    const cases: { call: Promise<unknown>; code: string }[] = [
      {
        call: quotesService().saveDraft(customer(IDS.customerA), IDS.jobA, QUOTE_BODY),
        code: 'FORBIDDEN',
      },
      {
        call: quotesService().adminListQuotes(worker(IDS.workerAUser), {}),
        code: 'FORBIDDEN',
      },
      {
        call: mediaService().createUpload(admin('media:moderate'), {
          contentType: 'image/png',
          byteSize: 10,
          checksumSha256: 'a'.repeat(64),
          purpose: 'job_photo',
        }),
        code: 'FORBIDDEN',
      },
      {
        call: mediaService({ findById: async () => null }).getDownload(
          customer(IDS.customerA),
          IDS.mediaA,
        ),
        code: 'MEDIA_NOT_FOUND',
      },
    ];

    for (const testCase of cases) {
      const error = await expectRejected(testCase.call, { codes: [testCase.code] });
      expect(error.code).toBe(testCase.code);
      expect(error.message.length).toBeGreaterThan(0);
      expect(error.message.length).toBeLessThanOrEqual(500);
      expectSafe(error);
    }
  });

  it('never echoes an attacker-supplied identifier back in the message', async () => {
    const hostileId = "1'; DROP TABLE quotes; --";
    const error = await expectRejected(
      quotesService({ findById: async () => null }).getQuote(customer(IDS.customerA), hostileId),
      { codes: ['QUOTE_NOT_FOUND'], statuses: [404] },
    );
    expect(error.message).not.toContain('DROP');
    expect(error.message).not.toContain(hostileId);
    expectSafe(error);
  });

  it('keeps a processing failure free of byte offsets, paths and stack frames', () => {
    const error = (() => {
      try {
        processImage({ declaredContentType: 'image/png', bytes: buildPng({ corruptCrc: true }) });
        return null;
      } catch (caught) {
        return caught;
      }
    })();

    expect(error).toBeInstanceOf(MediaProcessingError);
    const processing = error as MediaProcessingError;
    expect(processing.code).toBe('CHECKSUM_CRC');
    expect(processing.message).not.toMatch(/\/workspace|node_modules|\.ts:\d+/);
    expectSafe(new AppError(processing.code, processing.message, 422));
  });

  it('does not serialize token material through a denial', async () => {
    const forged = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJhZG1pbiJ9.synthetic';
    const error = await expectRejected(
      mediaService({ findById: async () => null }).getDownload(customer(IDS.customerA), forged),
      { codes: ['MEDIA_NOT_FOUND'] },
    );
    expect(JSON.stringify(clientPayload(error))).not.toContain(forged);
    expectSafe(error);
  });

  it('uses uppercase snake-case codes and has no free-form detail bag', async () => {
    const error = await expectRejected(quotesService().saveDraft(customer(IDS.customerA), IDS.jobA, QUOTE_BODY), {
      codes: ['FORBIDDEN'],
    });
    expect(error.code).toMatch(/^[A-Z][A-Z0-9_]+$/);
    expect(Object.keys(error).sort()).toEqual(['code', 'name', 'status']);
  });
});
