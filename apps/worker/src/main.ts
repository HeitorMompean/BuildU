import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module.js';
import { loadWorkerConfig, requireQueueUrl } from './config.js';
import { SqsService } from '@hs/backend/src/reliability/sqs/sqs.service.js';

async function bootstrap(): Promise<void> {
  const config = loadWorkerConfig();
  // Fail before opening a pool or polling an unknown queue.
  requireQueueUrl(config);

  const ctx = await NestFactory.createApplicationContext(WorkerModule, {
    logger: ['error', 'warn', 'log'],
  });
  // SIGTERM/SIGINT stop polling, drain in-flight handlers, then close the pool.
  ctx.enableShutdownHooks();

  const consumer = ctx.get(SqsService);
  console.log(
    JSON.stringify({
      level: 'info',
      event: 'worker.bootstrapped',
      ts: new Date().toISOString(),
      environment: config.APP_ENV,
      consumer: consumer.consumerName,
      concurrency: config.WORKER_CONCURRENCY,
      pollWaitSeconds: config.WORKER_POLL_WAIT_SECONDS,
      visibilityTimeoutSeconds: config.WORKER_VISIBILITY_TIMEOUT_SECONDS,
      maxReceiveCount: config.WORKER_MAX_RECEIVE_COUNT,
      dlqConfigured: Boolean(config.SQS_DOMAIN_JOBS_DLQ_URL),
    }),
  );
}

bootstrap().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      level: 'error',
      event: 'worker.bootstrap_failed',
      ts: new Date().toISOString(),
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exit(1);
});
