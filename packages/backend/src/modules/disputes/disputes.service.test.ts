import {
  adminPrincipal,
  customerPrincipal,
  unsafeId,
  workerPrincipal,
} from '@hs/domain';
import type { Kysely } from 'kysely';
import { describe, expect, it, vi } from 'vitest';

import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  AdminDisputeListFilter,
  DisputeBookingRecord,
  DisputeRecord,
  DisputesRepository,
  EvidenceAsset,
} from './disputes.repository.js';
import { DisputesService } from './disputes.service.js';

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const DISPUTE_ID = '22222222-2222-4222-8222-222222222222';
const CUSTOMER_ID = '99999999-9999-4999-8999-999999999999';
const WORKER_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_ID = '88888888-8888-4888-8888-888888888888';
const ADMIN_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const MEDIA_ID = '44444444-4444-4444-8444-444444444444';

const customer = customerPrincipal(unsafeId(CUSTOMER_ID));
const worker = workerPrincipal(unsafeId(WORKER_USER_ID));
const reader = adminPrincipal(unsafeId(ADMIN_ID), ['disputes:read']);
const resolver = adminPrincipal(unsafeId(ADMIN_ID), ['disputes:read', 'disputes:resolve']);

const RECENT = new Date(Date.now() - 2 * 86_400_000).toISOString();

function booking(overrides: Partial<DisputeBookingRecord> = {}): DisputeBookingRecord {
  return {
    id: BOOKING_ID,
    customerId: CUSTOMER_ID,
    workerUserId: WORKER_USER_ID,
    status: 'completed',
    completedAt: new Date(RECENT),
    disputeId: null,
    ...overrides,
  };
}

interface FakeDisputeRow {
  id: string;
  bookingId: string;
  openedByUserId: string;
  status: string;
  reason: string;
  resolutionSummary: string | null;
  resolvedByUserId: string | null;
  resolvedAt: Date | null;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface FakeEvent {
  disputeId: string;
  fromStatus: string | null;
  toStatus: string;
  actorUserId: string | null;
  note: string | null;
}

class FakeRepository {
  booking: DisputeBookingRecord | null = booking();
  disputes: FakeDisputeRow[] = [];
  events: FakeEvent[] = [];
  assets: EvidenceAsset[] = [];
  adminFilters: AdminDisputeListFilter[] = [];

  async findBooking(): Promise<DisputeBookingRecord | null> {
    return this.booking;
  }

  async lockBooking(): Promise<Pick<DisputeBookingRecord, 'id' | 'status' | 'disputeId'> | null> {
    return this.booking
      ? { id: this.booking.id, status: this.booking.status, disputeId: this.booking.disputeId }
      : null;
  }

  async findActiveForBooking(): Promise<{ id: string } | null> {
    return null;
  }

  private toRecord(row: FakeDisputeRow): DisputeRecord {
    const events = this.events.filter((e) => e.disputeId === row.id);
    const resolved = events.filter((e) => e.toStatus === 'resolved').at(-1);
    return {
      ...row,
      resolutionNote: resolved?.note ?? null,
      version: events.length,
    };
  }

  async findById(id: string): Promise<DisputeRecord | null> {
    const row = this.disputes.find((d) => d.id === id);
    return row ? this.toRecord(row) : null;
  }

  async lockById(_trx: unknown, id: string): Promise<DisputeRecord | null> {
    return this.findById(id);
  }

  async countEvents(_trx: unknown, disputeId: string): Promise<number> {
    return this.events.filter((e) => e.disputeId === disputeId).length;
  }

  async insertDispute(
    _trx: unknown,
    input: { bookingId: string; openedByUserId: string; reason: string },
  ): Promise<{ id: string }> {
    this.disputes.push({
      id: DISPUTE_ID,
      bookingId: input.bookingId,
      openedByUserId: input.openedByUserId,
      status: 'open',
      reason: input.reason,
      resolutionSummary: null,
      resolvedByUserId: null,
      resolvedAt: null,
      description: null,
      createdAt: new Date('2026-03-05T09:00:00.000Z'),
      updatedAt: new Date('2026-03-05T09:00:00.000Z'),
    });
    return { id: DISPUTE_ID };
  }

  async appendEvent(_trx: unknown, input: FakeEvent): Promise<void> {
    this.events.push(input);
    if (input.note && input.fromStatus === null) {
      const row = this.disputes.find((d) => d.id === input.disputeId);
      if (row) row.description = input.note;
    }
  }

  async setBookingDispute(_trx: unknown, bookingId: string, disputeId: string): Promise<boolean> {
    if (!this.booking || this.booking.id !== bookingId || this.booking.disputeId !== null) return false;
    this.booking = { ...this.booking, disputeId };
    return true;
  }

  async transition(
    _trx: unknown,
    id: string,
    fromStatus: string,
    input: {
      to: string;
      actorUserId: string | null;
      note: string | null;
      resolution?: { summary: string; resolvedByUserId: string };
    },
  ): Promise<boolean> {
    const row = this.disputes.find((d) => d.id === id);
    if (!row || row.status !== fromStatus) return false;
    row.status = input.to;
    if (input.resolution) {
      row.resolutionSummary = input.resolution.summary;
      row.resolvedByUserId = input.resolution.resolvedByUserId;
      row.resolvedAt = new Date('2026-03-06T09:00:00.000Z');
    }
    return true;
  }

  async findEvidenceAssets(ids: readonly string[], ownerUserId: string): Promise<readonly EvidenceAsset[]> {
    return this.assets.filter(
      (asset) => ids.includes(asset.id) && asset.ownerUserId === ownerUserId && asset.purpose === 'dispute_evidence' && asset.status !== 'deleted',
    );
  }

  async listForAdmin(filter: AdminDisputeListFilter): Promise<readonly DisputeRecord[]> {
    this.adminFilters.push(filter);
    return this.disputes
      .filter((d) => filter.status === undefined || d.status === filter.status)
      .map((d) => this.toRecord(d));
  }
}

function build(repo = new FakeRepository()) {
  const audit = { record: vi.fn(async () => undefined) } as unknown as AuditService;
  const db = {
    transaction: () => ({ execute: async (fn: (trx: unknown) => unknown) => fn({}) }),
  } as unknown as Kysely<DB>;
  return { repo, audit, service: new DisputesService(repo as unknown as DisputesRepository, audit, db) };
}

const INPUT = { reason: 'quality' as const, description: 'The job was left unfinished and the floor is still damaged.' };

describe('DisputesService.openDispute', () => {
  it('opens one dispute on a completed booking', async () => {
    const { service, repo, audit } = build();
    const dto = await service.openDispute(customer, BOOKING_ID, INPUT);

    expect(dto.status).toBe('open');
    expect(dto.version).toBe(1);
    expect(dto.description).toContain('unfinished');
    expect(repo.events).toHaveLength(1);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'disputes.opened' }));
  });

  it('refuses a booking that has not completed', async () => {
    const { service, repo } = build();
    repo.booking = booking({ status: 'in_progress' });
    await expect(service.openDispute(customer, BOOKING_ID, INPUT)).rejects.toMatchObject({
      code: 'DISPUTE_NOT_ELIGIBLE',
      status: 409,
    });
  });

  it('refuses a cancelled booking', async () => {
    const { service, repo } = build();
    repo.booking = booking({ status: 'cancelled' });
    await expect(service.openDispute(customer, BOOKING_ID, INPUT)).rejects.toMatchObject({
      code: 'DISPUTE_NOT_ELIGIBLE',
    });
  });

  it('refuses a booking completed outside the 30-day window', async () => {
    const { service, repo } = build();
    repo.booking = booking({ completedAt: new Date(Date.now() - 31 * 86_400_000) });
    await expect(service.openDispute(customer, BOOKING_ID, INPUT)).rejects.toMatchObject({
      code: 'DISPUTE_WINDOW_CLOSED',
      status: 409,
    });
  });

  it('refuses a second active dispute', async () => {
    const { service, repo } = build();
    repo.booking = booking({ disputeId: DISPUTE_ID });
    await expect(service.openDispute(customer, BOOKING_ID, INPUT)).rejects.toMatchObject({
      code: 'DISPUTE_ALREADY_OPEN',
      status: 409,
    });
    expect(repo.disputes).toHaveLength(0);
  });

  it('refuses a non-participant', async () => {
    const { service, repo } = build();
    const stranger = customerPrincipal(unsafeId(OTHER_ID));
    await expect(service.openDispute(stranger, BOOKING_ID, INPUT)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
    expect(repo.disputes).toHaveLength(0);
  });

  it('accepts evidence the caller uploaded for a dispute', async () => {
    const { service, repo } = build();
    repo.assets = [
      { id: MEDIA_ID, status: 'quarantine', purpose: 'dispute_evidence', ownerUserId: CUSTOMER_ID },
    ];
    const dto = await service.openDispute(customer, BOOKING_ID, { ...INPUT, evidenceMediaIds: [MEDIA_ID] });
    expect(dto.evidence).toEqual([]);
  });

  it('refuses evidence owned by someone else without naming it', async () => {
    const { service, repo } = build();
    repo.assets = [
      { id: MEDIA_ID, status: 'ready', purpose: 'dispute_evidence', ownerUserId: OTHER_ID },
    ];
    let error: unknown;
    try {
      await service.openDispute(customer, BOOKING_ID, { ...INPUT, evidenceMediaIds: [MEDIA_ID] });
    } catch (caught) {
      error = caught;
    }
    expect(error).toMatchObject({ code: 'UNOWNED_EVIDENCE', status: 403 });
    expect(String((error as Error).message)).not.toContain(MEDIA_ID);
    expect(repo.disputes).toHaveLength(0);
  });

  it('refuses evidence uploaded for another purpose or already rejected', async () => {
    const { service, repo } = build();
    repo.assets = [
      { id: MEDIA_ID, status: 'ready', purpose: 'job_photo', ownerUserId: CUSTOMER_ID },
    ];
    await expect(
      service.openDispute(customer, BOOKING_ID, { ...INPUT, evidenceMediaIds: [MEDIA_ID] }),
    ).rejects.toMatchObject({ code: 'UNOWNED_EVIDENCE' });
  });
});

describe('DisputesService.getDispute', () => {
  async function opened() {
    const built = build();
    await built.service.openDispute(customer, BOOKING_ID, INPUT);
    return built;
  }

  it('lets each participant read their dispute', async () => {
    const { service } = await opened();
    expect((await service.getDispute(customer, DISPUTE_ID)).id).toBe(DISPUTE_ID);
    expect((await service.getDispute(worker, DISPUTE_ID)).id).toBe(DISPUTE_ID);
  });

  it('refuses an unrelated customer', async () => {
    const { service } = await opened();
    await expect(
      service.getDispute(customerPrincipal(unsafeId(OTHER_ID)), DISPUTE_ID),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
  });

  it('allows an administrator with disputes:read', async () => {
    const { service } = await opened();
    expect((await service.getDispute(reader, DISPUTE_ID)).id).toBe(DISPUTE_ID);
  });
});

describe('DisputesService.adminResolveDispute', () => {
  async function opened() {
    const built = build();
    await built.service.openDispute(customer, BOOKING_ID, INPUT);
    return built;
  }

  const RESOLUTION = {
    outcome: 'customer' as const,
    summary: 'Evidence supports the customer; the worker is asked to return.',
    version: 1,
  };

  it('moves open through under_review to resolved with the outcome recorded', async () => {
    const { service, repo } = await opened();
    const dto = await service.adminResolveDispute(resolver, DISPUTE_ID, RESOLUTION);

    expect(dto.status).toBe('resolved');
    expect(dto.version).toBe(3);
    expect(dto.resolution).toMatchObject({ outcome: 'customer', resolvedBy: ADMIN_ID });
    expect(repo.events.map((event) => event.toStatus)).toEqual(['open', 'under_review', 'resolved']);
    expect(repo.events[2]?.note).toContain('customer');
  });

  it('never changes the booking status or automates money', async () => {
    const { service, repo } = await opened();
    const before = repo.booking?.status;
    await service.adminResolveDispute(resolver, DISPUTE_ID, RESOLUTION);
    expect(repo.booking?.status).toBe(before);
  });

  it('rejects a stale version without transitioning', async () => {
    const { service, repo } = await opened();
    await expect(
      service.adminResolveDispute(resolver, DISPUTE_ID, { ...RESOLUTION, version: 2 }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION', status: 409 });
    expect(repo.disputes[0]?.status).toBe('open');
  });

  it('refuses to resolve twice, even with the latest version', async () => {
    const { service } = await opened();
    const resolved = await service.adminResolveDispute(resolver, DISPUTE_ID, RESOLUTION);
    await expect(
      service.adminResolveDispute(resolver, DISPUTE_ID, { ...RESOLUTION, version: resolved.version }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('requires disputes:resolve', async () => {
    const { service } = await opened();
    await expect(
      service.adminResolveDispute(reader, DISPUTE_ID, RESOLUTION),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
  });

  it('requires a real summary', async () => {
    const { service } = await opened();
    await expect(
      service.adminResolveDispute(resolver, DISPUTE_ID, { ...RESOLUTION, summary: 'ok' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESOLUTION', status: 400 });
  });

  it('reports a missing dispute', async () => {
    const { service } = build();
    await expect(
      service.adminResolveDispute(resolver, DISPUTE_ID, RESOLUTION),
    ).rejects.toMatchObject({ code: 'DISPUTE_NOT_FOUND', status: 404 });
  });
});

describe('DisputesService.adminListDisputes', () => {
  it('filters by status for an administrator with disputes:read', async () => {
    const { service, repo } = build();
    await service.openDispute(customer, BOOKING_ID, INPUT);
    const page = await service.adminListDisputes(reader, { status: 'open' });
    expect(page.items).toHaveLength(1);
    expect(repo.adminFilters[0]?.status).toBe('open');
  });

  it('refuses a non-administrator', async () => {
    const { service } = build();
    await expect(service.adminListDisputes(customer, {})).rejects.toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
  });
});
