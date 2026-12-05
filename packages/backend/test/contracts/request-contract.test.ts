// R04-G request-contract and authorization-metadata tests.
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';

import { CurrentUser } from '../../src/common/decorators/current-user.decorator.js';
import { CatalogController } from '../../src/modules/catalog/catalog.controller.js';
import { IdentityController } from '../../src/modules/identity/identity.controller.js';
import { JobsController } from '../../src/modules/jobs/jobs.controller.js';
import { MediaController } from '../../src/modules/media/media.controller.js';
import { ReviewsController } from '../../src/modules/reviews/reviews.controller.js';
import {
  AUTH_METADATA,
  IDEMPOTENT_METADATA,
  OWNERSHIP_METADATA,
  PERMISSIONS_METADATA,
  PageMetaDto,
} from '../../src/modules/operations/dto/api-contract.js';
import { CreateJobDto } from '../../src/modules/jobs/dto/jobs.dto.js';
import { MoneyDto } from '../../src/modules/operations/dto/api-contract.js';
import { CreateQuoteDto } from '../../src/modules/quotes/dto/quotes.dto.js';
import { CreateReviewDto } from '../../src/modules/reviews/dto/reviews.dto.js';
import { RegisterDeviceDto } from '../../src/modules/notifications/dto/notifications.dto.js';
import { UpdateMeDto } from '../../src/modules/identity/dto/identity.dto.js';
import { CursorQueryDto } from '../../src/modules/operations/dto/api-contract.js';

async function errorsOf<T extends object>(type: new () => T, plain: object): Promise<string[]> {
  const instance = plainToInstance(type, plain);
  const errors = await validate(instance, { whitelist: true, forbidUnknownValues: false });
  return errors.map((error) => error.property);
}

const VALID_JOB = {
  serviceId: '2f1c9c2e-6f1c-4c1e-9a5e-6b1f2a3c4d5e',
  title: 'Leaking kitchen tap',
  description: 'The kitchen tap has leaked continuously since this morning.',
  schedule: { startAt: '2026-12-05T09:00:00.000Z', endAt: null, flexibility: 'fixed' },
  location: {
    latitude: 51.5,
    longitude: -0.12,
    addressLine1: '1 Example Street',
    city: 'London',
    postcode: 'SW1A 1AA',
  },
};

describe('request DTO validation', () => {
  it('accepts a valid job and rejects missing or malformed fields', async () => {
    expect(await errorsOf(CreateJobDto, VALID_JOB)).toEqual([]);
    expect(await errorsOf(CreateJobDto, { ...VALID_JOB, title: 'x' })).toContain('title');
    expect(
      await errorsOf(CreateJobDto, {
        ...VALID_JOB,
        location: { ...VALID_JOB.location, latitude: 120 },
      }),
    ).toContain('location');
    expect(await errorsOf(CreateJobDto, { ...VALID_JOB, schedule: { startAt: 'tomorrow' } })).toContain(
      'schedule',
    );
  });

  it('rejects floats and non-ISO currencies while allowing signed minor units', async () => {
    expect(await errorsOf(MoneyDto, { amountMinor: '12.50', currency: 'GBP' })).toContain(
      'amountMinor',
    );
    expect(await errorsOf(MoneyDto, { amountMinor: '2500', currency: 'gbp' })).toContain('currency');
    expect(await errorsOf(MoneyDto, { amountMinor: '-2500', currency: 'GBP' })).toEqual([]);
    expect(await errorsOf(MoneyDto, { amountMinor: '2500', currency: 'GBP' })).toEqual([]);
  });

  it('requires at least one quote line item and enforces integer quantities', async () => {
    expect(
      await errorsOf(CreateQuoteDto, {
        lineItems: [],
        validUntil: '2026-12-06T00:00:00.000Z',
      }),
    ).toContain('lineItems');
    expect(
      await errorsOf(CreateQuoteDto, {
        lineItems: [{ description: 'Callout', quantity: 1.5, unitAmountMinor: '4500' }],
        validUntil: '2026-12-06T00:00:00.000Z',
      }),
    ).toContain('lineItems');
    expect(
      await errorsOf(CreateQuoteDto, {
        lineItems: [{ description: 'Callout', quantity: 1, unitAmountMinor: '-4500' }],
        validUntil: '2026-12-06T00:00:00.000Z',
      }),
    ).toContain('lineItems');
  });

  it('constrains review ratings and device tokens', async () => {
    expect(await errorsOf(CreateReviewDto, { rating: 6 })).toContain('rating');
    expect(await errorsOf(CreateReviewDto, { rating: 5 })).toEqual([]);
    expect(
      await errorsOf(RegisterDeviceDto, { platform: 'ios', token: 'short', appVersion: '1.0.0' }),
    ).toContain('token');
  });

  it('rejects unsafe profile fields and out-of-range pagination limits', async () => {
    expect(await errorsOf(UpdateMeDto, { phone: '07123456789', version: 1 })).toContain('phone');
    expect(await errorsOf(CursorQueryDto, { limit: 0 })).toContain('limit');
    expect(await errorsOf(CursorQueryDto, { limit: 101 })).toContain('limit');
    expect(await errorsOf(CursorQueryDto, { limit: 20 })).toEqual([]);
    expect(await errorsOf(PageMetaDto, { nextCursor: null })).toEqual([]);
  });
});

describe('authorization metadata', () => {
  const metadataFor = (controller: object, method: string, key: string): unknown =>
    Reflect.getMetadata(key, (controller as Record<string, unknown>)[method] as object);

  it('marks catalog reads public and product routes bearer-authenticated', () => {
    expect(metadataFor(CatalogController.prototype, 'listServices', AUTH_METADATA)).toBe('public');
    expect(metadataFor(CatalogController.prototype, 'listServices', OWNERSHIP_METADATA)).toBe('public');
    expect(metadataFor(JobsController.prototype, 'getJob', AUTH_METADATA)).toBe('bearer');
    expect(metadataFor(JobsController.prototype, 'getJob', OWNERSHIP_METADATA)).toBe('participant');
  });

  it('records explicit permissions for admin routes', () => {
    expect(metadataFor(IdentityController.prototype, 'adminListUsers', PERMISSIONS_METADATA)).toEqual([
      'users:read',
    ]);
    expect(
      metadataFor(IdentityController.prototype, 'adminUpdateUserStatus', PERMISSIONS_METADATA),
    ).toEqual(['users:manage']);
    expect(metadataFor(MediaController.prototype, 'adminModerateMedia', PERMISSIONS_METADATA)).toEqual([
      'media:moderate',
    ]);
    expect(metadataFor(ReviewsController.prototype, 'adminModerateReview', PERMISSIONS_METADATA)).toEqual([
      'reviews:moderate',
    ]);
    expect(metadataFor(IdentityController.prototype, 'adminListAudit', PERMISSIONS_METADATA)).toEqual([
      'audit:read',
    ]);
  });

  it('requires idempotency on creation and transition routes', () => {
    expect(metadataFor(JobsController.prototype, 'createJob', IDEMPOTENT_METADATA)).toBe(true);
    expect(metadataFor(JobsController.prototype, 'cancelJob', IDEMPOTENT_METADATA)).toBe(true);
    expect(metadataFor(JobsController.prototype, 'updateJob', IDEMPOTENT_METADATA)).toBeUndefined();
    expect(metadataFor(ReviewsController.prototype, 'createBookingReview', IDEMPOTENT_METADATA)).toBe(
      true,
    );
  });

  it('exposes a typed current-user decorator for ownership checks', () => {
    expect(CurrentUser).toBeTypeOf('function');
  });
});
