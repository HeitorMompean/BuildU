import { describe, expect, it } from 'vitest';

import {
  buildEnvelope,
  MAX_MESSAGE_BYTES,
  MalformedMessageError,
  parseEnvelope,
} from './envelope.js';

const valid = {
  eventId: 'evt-0001',
  eventType: 'quotes.expire_due',
  aggregateType: 'quote',
  aggregateId: 'quote-1',
  occurredAt: new Date('2026-04-01T10:00:00.000Z'),
};

describe('job event envelope', () => {
  it('round-trips a built envelope', () => {
    const body = buildEnvelope({ ...valid, payload: { cutoff: '2026-04-01' } });
    const parsed = parseEnvelope(body);
    expect(parsed.eventId).toBe('evt-0001');
    expect(parsed.eventType).toBe('quotes.expire_due');
    expect(parsed.aggregateId).toBe('quote-1');
    expect(parsed.occurredAt.toISOString()).toBe('2026-04-01T10:00:00.000Z');
    expect(parsed.payload).toEqual({ cutoff: '2026-04-01' });
    expect(parsed.bodyBytes).toBe(Buffer.byteLength(body, 'utf8'));
  });

  it('falls back to the event id for correlation and defaults the payload', () => {
    const parsed = parseEnvelope(buildEnvelope(valid));
    expect(parsed.correlationId).toBe('evt-0001');
    expect(parsed.requestId).toBeNull();
    expect(parsed.payload).toEqual({});
  });

  it('keeps an explicit correlation and request id', () => {
    const parsed = parseEnvelope(
      buildEnvelope({ ...valid, correlationId: 'corr-9', requestId: 'req-9' }),
    );
    expect(parsed.correlationId).toBe('corr-9');
    expect(parsed.requestId).toBe('req-9');
  });

  it.each([
    ['empty body', ''],
    ['not json', '{nope'],
    ['a json array', '[]'],
    ['a json scalar', '42'],
  ])('rejects %s', (_label, body) => {
    expect(() => parseEnvelope(body)).toThrow(MalformedMessageError);
  });

  it('rejects an unsupported schema version', () => {
    const body = JSON.stringify({ ...valid, schemaVersion: 2 });
    expect(() => parseEnvelope(body)).toThrow(/schemaVersion/);
  });

  it('rejects a missing or malformed event id', () => {
    const body = JSON.stringify({ ...valid, schemaVersion: 1, eventId: '' });
    expect(() => parseEnvelope(body)).toThrow(MalformedMessageError);
    const spaced = JSON.stringify({ ...valid, schemaVersion: 1, eventId: 'has spaces' });
    expect(() => parseEnvelope(spaced)).toThrow(MalformedMessageError);
  });

  it('rejects a non-dotted event type', () => {
    const body = JSON.stringify({ ...valid, schemaVersion: 1, eventType: 'expire' });
    expect(() => parseEnvelope(body)).toThrow(/eventType/);
  });

  it('rejects an invalid occurredAt', () => {
    const body = JSON.stringify({ ...valid, schemaVersion: 1, occurredAt: 'yesterday' });
    expect(() => parseEnvelope(body)).toThrow(/occurredAt/);
  });

  it('rejects a non-object payload', () => {
    const body = JSON.stringify({ ...valid, schemaVersion: 1, payload: [1, 2] });
    expect(() => parseEnvelope(body)).toThrow(/payload/);
  });

  it('rejects an oversized body before parsing it', () => {
    const oversized = 'x'.repeat(MAX_MESSAGE_BYTES + 1);
    expect(() => parseEnvelope(oversized)).toThrow(/exceeds/);
    expect(Buffer.byteLength(oversized, 'utf8')).toBeGreaterThan(MAX_MESSAGE_BYTES);
  });

  it('ignores unknown extra keys so producers can add fields', () => {
    const body = JSON.stringify({ ...valid, schemaVersion: 1, futureField: true });
    expect(parseEnvelope(body).eventId).toBe('evt-0001');
  });
});
