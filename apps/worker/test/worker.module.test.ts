import { describe, expect, it } from 'vitest';
import { DATABASE_CONNECTION } from '@hs/backend/src/modules/identity/identity.repository.js';
import type { ConsumerHealth } from '@hs/backend/src/reliability/sqs/sqs.service.js';
import { INBOX_DELIVERER, SQS_TRANSPORT } from '@hs/backend/src/reliability/sqs/tokens.js';

import { loadWorkerConfig } from '../src/config.js';
import {
  consumerOptionsFromConfig,
  createQueueTransport,
  leaseOwner,
  SqsListener,
} from '../src/sqs-listener.js';
import { WorkerDatabaseModule } from '../src/database.js';
import { WorkerModule } from '../src/worker.module.js';

function providerTokens(module: unknown): unknown[] {
  const providers = (Reflect.getMetadata('providers', module) ?? []) as Array<
    { provide?: unknown } | unknown
  >;
  return providers.map((provider) =>
    typeof provider === 'object' && provider !== null && 'provide' in provider
      ? (provider as { provide: unknown }).provide
      : provider,
  );
}

function config(overrides: Record<string, string> = {}) {
  return loadWorkerConfig({
    SQS_DOMAIN_JOBS_QUEUE_URL: 'http://127.0.0.1:9324/000000000000/hs-test-domain-jobs',
    SQS_DOMAIN_JOBS_DLQ_URL: 'http://127.0.0.1:9324/000000000000/hs-test-domain-jobs-dlq',
    ...overrides,
  } as unknown as NodeJS.ProcessEnv);
}

const health: ConsumerHealth = {
  status: 'ready',
  ready: true,
  running: true,
  inFlight: 0,
  capacity: 4,
  lastPollAt: '2026-05-01T10:00:00.000Z',
  lastPollError: null,
  consecutivePollFailures: 0,
  stats: {
    received: 0,
    processed: 0,
    duplicates: 0,
    inFlightSkipped: 0,
    retried: 0,
    redriven: 0,
    deleted: 0,
    malformed: 0,
    unknownEventType: 0,
  },
};

describe('worker composition root wiring', () => {
  it('refuses to build a transport without a queue URL', () => {
    const empty = loadWorkerConfig({} as NodeJS.ProcessEnv);
    expect(() => createQueueTransport(empty)).toThrow(/SQS_DOMAIN_JOBS_QUEUE_URL/);
  });

  it('maps configuration onto consumer options', () => {
    const mapped = consumerOptionsFromConfig(
      config({ WORKER_CONCURRENCY: '6', WORKER_MAX_RECEIVE_COUNT: '4', WORKER_VISIBILITY_TIMEOUT_SECONDS: '90' }),
    );
    expect(mapped).toMatchObject({
      consumerName: 'domain_jobs',
      maxConcurrency: 6,
      waitSeconds: 20,
      visibilityTimeoutSeconds: 90,
      maxReceiveCount: 4,
      heartbeat: true,
      autostart: true,
    });
  });

  it('uses a per-instance scheduler lease owner', () => {
    const owner = leaseOwner(config());
    expect(owner).toContain('domain_jobs');
    expect(owner).toContain(String(process.pid));
    expect(owner).not.toBe(leaseOwner(config({ WORKER_CONSUMER_NAME: 'domain_jobs_secondary' })));
  });

  it('registers the inbox and transport providers', () => {
    const tokens = providerTokens(WorkerModule);
    expect(tokens).toContain(INBOX_DELIVERER);
    expect(tokens).toContain(SQS_TRANSPORT);
  });

  it('binds the pool in a global module the feature modules can see', () => {
    const imports = (Reflect.getMetadata('imports', WorkerModule) ?? []) as unknown[];

    expect(imports).toContain(WorkerDatabaseModule);
    expect(Reflect.getMetadata('__module:global__', WorkerDatabaseModule)).toBe(true);
    expect(providerTokens(WorkerDatabaseModule)).toContain(DATABASE_CONNECTION);
    expect(Reflect.getMetadata('exports', WorkerDatabaseModule)).toContain(DATABASE_CONNECTION);
  });

  it('describes readiness without exposing the queue URL', () => {
    const listener = new SqsListener({ health: () => health }, config());

    const snapshot = listener.snapshot();

    expect(snapshot).toMatchObject({
      consumerName: 'domain_jobs',
      concurrency: 4,
      queueConfigured: true,
      dlqConfigured: true,
    });
    expect(JSON.stringify(snapshot)).not.toMatch(/hs-test-domain-jobs|127\.0\.0\.1/);
    expect(JSON.stringify(snapshot)).not.toContain('127.0.0.1');
  });
});
