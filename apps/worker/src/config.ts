import { z } from 'zod';

const boundedInt = (min: number, max: number, fallback: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback);

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  APP_ENV: z.string().default('staging'),
  AWS_REGION: z.string().default('us-east-1'),
  /** Domain jobs queue the worker consumes. Required unless autostart is off. */
  SQS_DOMAIN_JOBS_QUEUE_URL: z.string().default(''),
  /** Documented for operations; the worker never writes to the DLQ directly. */
  SQS_DOMAIN_JOBS_DLQ_URL: z.string().default(''),
  DATABASE_URL: z.string().optional(),
  DATABASE_SSL: z.enum(['true', 'false']).default('false'),
  DATABASE_MAX_CONNECTIONS: boundedInt(1, 100, 10),
  WORKER_CONSUMER_NAME: z
    .string()
    .regex(/^[a-z][a-z0-9_]{1,63}$/)
    .default('domain_jobs'),
  WORKER_CONCURRENCY: boundedInt(1, 50, 4),
  WORKER_POLL_WAIT_SECONDS: boundedInt(0, 20, 20),
  WORKER_VISIBILITY_TIMEOUT_SECONDS: boundedInt(1, 12 * 60 * 60, 120),
  WORKER_MAX_RECEIVE_COUNT: boundedInt(1, 1000, 5),
  WORKER_SHUTDOWN_TIMEOUT_MS: boundedInt(1_000, 10 * 60_000, 25_000),
  WORKER_HEALTH_LOG_INTERVAL_MS: boundedInt(0, 60 * 60_000, 60_000),
  /** Tests and non-SQS environments boot the composition root without polling. */
  WORKER_AUTOSTART: z.enum(['true', 'false']).default('true'),
});

export type WorkerConfig = z.infer<typeof schema>;

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  return schema.parse(env);
}

/**
 * The queue URL is configuration, not a secret, but a worker without it cannot
 * consume anything: fail at startup rather than polling an empty string.
 */
export function requireQueueUrl(config: WorkerConfig): string {
  if (!config.SQS_DOMAIN_JOBS_QUEUE_URL) {
    throw new Error('SQS_DOMAIN_JOBS_QUEUE_URL is required to start the job worker');
  }
  return config.SQS_DOMAIN_JOBS_QUEUE_URL;
}
