import { describe, expect, it } from 'vitest';

import { loadWorkerConfig, requireQueueUrl } from '../src/config.js';

describe('worker configuration', () => {
  it('defaults to the twenty-second long poll and a bounded pool', () => {
    const config = loadWorkerConfig({} as NodeJS.ProcessEnv);
    expect(config.APP_ENV).toBe('staging');
    expect(config.WORKER_POLL_WAIT_SECONDS).toBe(20);
    expect(config.WORKER_CONCURRENCY).toBe(4);
    expect(config.WORKER_VISIBILITY_TIMEOUT_SECONDS).toBe(120);
    expect(config.WORKER_MAX_RECEIVE_COUNT).toBe(5);
    expect(config.WORKER_AUTOSTART).toBe('true');
  });

  it('coerces numeric settings and rejects out-of-range values', () => {
    const config = loadWorkerConfig({
      WORKER_CONCURRENCY: '8',
      WORKER_POLL_WAIT_SECONDS: '20',
    } as unknown as NodeJS.ProcessEnv);
    expect(config.WORKER_CONCURRENCY).toBe(8);

    expect(() =>
      loadWorkerConfig({ WORKER_CONCURRENCY: '0' } as unknown as NodeJS.ProcessEnv),
    ).toThrow();
    expect(() =>
      loadWorkerConfig({ WORKER_POLL_WAIT_SECONDS: '21' } as unknown as NodeJS.ProcessEnv),
    ).toThrow();
  });

  it('rejects a consumer name the inbox would refuse', () => {
    expect(() =>
      loadWorkerConfig({ WORKER_CONSUMER_NAME: 'Domain-Jobs' } as unknown as NodeJS.ProcessEnv),
    ).toThrow();
  });

  it('fails startup when no queue is configured', () => {
    const config = loadWorkerConfig({} as NodeJS.ProcessEnv);
    expect(() => requireQueueUrl(config)).toThrow(/SQS_DOMAIN_JOBS_QUEUE_URL/);
    expect(
      requireQueueUrl(
        loadWorkerConfig({
          SQS_DOMAIN_JOBS_QUEUE_URL: 'http://localhost:9324/000000000000/hs-test-domain-jobs',
        } as unknown as NodeJS.ProcessEnv),
      ),
    ).toContain('hs-test-domain-jobs');
  });
});
