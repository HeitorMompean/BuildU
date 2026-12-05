import { AppError } from '../../common/errors/app-error.js';

/**
 * SQS message envelope for domain job events.
 *
 * The wire format is deliberately small and explicit: the queue carries the
 * identity of an event and a JSON payload, never credentials, tokens, payment
 * details or provider payloads. Validation happens before any handler runs, so
 * a malformed body is a permanent failure rather than a business error.
 */
export const JOB_EVENT_SCHEMA_VERSION = 1;

/** SQS rejects bodies above 256 KiB; we fail such a body before parsing it. */
export const MAX_MESSAGE_BYTES = 256 * 1024;

const EVENT_TYPE = /^[a-z][a-z0-9_]{1,63}(\.[a-z0-9_]{1,63})+$/;
const AGGREGATE_TYPE = /^[a-z][a-z0-9_]{1,63}$/;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export interface JobEventEnvelope {
  readonly schemaVersion: number;
  /** Stable event identity: the inbox deduplication key. */
  readonly eventId: string;
  /** Dotted lower snake case, e.g. `quotes.expire_due`. */
  readonly eventType: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly occurredAt: Date;
  /** Correlation id propagated through logs; falls back to the event id. */
  readonly correlationId: string;
  readonly requestId: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly bodyBytes: number;
}

/** Invalid body or identity: retrying the same bytes cannot succeed. */
export class MalformedMessageError extends AppError {
  constructor(code: string, message: string) {
    super(code, message, 400);
    this.name = 'MalformedMessageError';
  }
}

/** No handler is registered for a well-formed event type. */
export class UnknownEventTypeError extends AppError {
  readonly eventType: string;

  constructor(eventType: string) {
    super('UNKNOWN_EVENT_TYPE', `no handler is registered for event type ${eventType}`, 400);
    this.name = 'UnknownEventTypeError';
    this.eventType = eventType;
  }
}

function malformed(code: string, message: string): MalformedMessageError {
  return new MalformedMessageError(code, message);
}

function requireString(
  record: Record<string, unknown>,
  key: string,
  pattern: RegExp | null,
  max: number,
): string {
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw malformed('INVALID_ENVELOPE', `${key} must be a non-empty string`);
  }
  if (value.length > max) {
    throw malformed('INVALID_ENVELOPE', `${key} is longer than ${max} characters`);
  }
  if (pattern && !pattern.test(value)) {
    throw malformed('INVALID_ENVELOPE', `${key} has an invalid format`);
  }
  return value;
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
  max: number,
): string | null {
  const value = record[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    throw malformed('INVALID_ENVELOPE', `${key} must be a string of at most ${max} characters`);
  }
  return value;
}

/**
 * Parses and validates an SQS body. Throws `MalformedMessageError` for anything
 * that is not a supported v1 envelope; unknown extra keys are ignored so a
 * producer can add fields without breaking older consumers.
 */
export function parseEnvelope(raw: string): JobEventEnvelope {
  const bodyBytes = Buffer.byteLength(raw, 'utf8');
  if (bodyBytes === 0) throw malformed('EMPTY_MESSAGE', 'the message body is empty');
  if (bodyBytes > MAX_MESSAGE_BYTES) {
    throw malformed('OVERSIZED_MESSAGE', `the message body exceeds ${MAX_MESSAGE_BYTES} bytes`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw malformed('INVALID_JSON', 'the message body is not JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw malformed('INVALID_ENVELOPE', 'the message body must be a JSON object');
  }
  const record = parsed as Record<string, unknown>;

  const schemaVersion = record['schemaVersion'];
  if (schemaVersion !== JOB_EVENT_SCHEMA_VERSION) {
    throw malformed(
      'UNSUPPORTED_SCHEMA_VERSION',
      `schemaVersion must be ${JOB_EVENT_SCHEMA_VERSION}`,
    );
  }

  const eventId = requireString(record, 'eventId', IDENTIFIER, 200);
  const eventType = requireString(record, 'eventType', EVENT_TYPE, 130);
  const aggregateType = requireString(record, 'aggregateType', AGGREGATE_TYPE, 65);
  const aggregateId = requireString(record, 'aggregateId', IDENTIFIER, 200);

  const occurredAtRaw = requireString(record, 'occurredAt', null, 64);
  const occurredAt = new Date(occurredAtRaw);
  if (Number.isNaN(occurredAt.getTime())) {
    throw malformed('INVALID_ENVELOPE', 'occurredAt must be an ISO-8601 instant');
  }

  const correlationId = optionalString(record, 'correlationId', 200) ?? eventId;
  const requestId = optionalString(record, 'requestId', 200);

  const rawPayload = record['payload'];
  if (
    rawPayload !== undefined &&
    rawPayload !== null &&
    (typeof rawPayload !== 'object' || Array.isArray(rawPayload))
  ) {
    throw malformed('INVALID_ENVELOPE', 'payload must be a JSON object when present');
  }
  const payload = (rawPayload ?? {}) as Readonly<Record<string, unknown>>;

  return {
    schemaVersion: JOB_EVENT_SCHEMA_VERSION,
    eventId,
    eventType,
    aggregateType,
    aggregateId,
    occurredAt,
    correlationId,
    requestId,
    payload,
    bodyBytes,
  };
}

/** Builds a v1 envelope; producers use this so the wire format stays one shape. */
export function buildEnvelope(input: {
  readonly eventId: string;
  readonly eventType: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly occurredAt: Date;
  readonly correlationId?: string;
  readonly requestId?: string;
  readonly payload?: Readonly<Record<string, unknown>>;
}): string {
  const envelope: Record<string, unknown> = {
    schemaVersion: JOB_EVENT_SCHEMA_VERSION,
    eventId: input.eventId,
    eventType: input.eventType,
    aggregateType: input.aggregateType,
    aggregateId: input.aggregateId,
    occurredAt: input.occurredAt.toISOString(),
    ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
    ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
    ...(input.payload !== undefined ? { payload: input.payload } : {}),
  };
  return JSON.stringify(envelope);
}
