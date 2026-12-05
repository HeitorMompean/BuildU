import { hostname } from 'node:os';

import { Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { SQSClient } from '@aws-sdk/client-sqs';
import { AwsSqsQueueTransport } from '@hs/backend/src/reliability/sqs/aws-sqs.transport.js';
import type { SqsConsumerOptions, ConsumerHealth } from '@hs/backend/src/reliability/sqs/sqs.service.js';
import type { SqsQueueTransport } from '@hs/backend/src/reliability/sqs/transport.js';

import { requireQueueUrl, type WorkerConfig } from './config.js';

export const WORKER_CONFIG = Symbol.for('hs.worker.config');

export const SQS_SERVICE = Symbol.for('hs.worker.sqs');

export function createQueueTransport(config: WorkerConfig): SqsQueueTransport {
  const client = new SQSClient({ region: config.AWS_REGION });
  return new AwsSqsQueueTransport(client, requireQueueUrl(config));
}

export function consumerOptionsFromConfig(config: WorkerConfig): SqsConsumerOptions {
  return {
    consumerName: config.WORKER_CONSUMER_NAME,
    maxConcurrency: config.WORKER_CONCURRENCY,
    waitSeconds: config.WORKER_POLL_WAIT_SECONDS,
    visibilityTimeoutSeconds: config.WORKER_VISIBILITY_TIMEOUT_SECONDS,
    maxReceiveCount: config.WORKER_MAX_RECEIVE_COUNT,
    shutdownTimeoutMs: config.WORKER_SHUTDOWN_TIMEOUT_MS,
    heartbeat: true,
    autostart: config.WORKER_AUTOSTART === 'true',
  };
}

/**
 * Lease owner for scheduler work claimed by this process. It must be unique per
 * instance so two workers never believe they hold the same lease.
 */
export function leaseOwner(config: WorkerConfig): string {
  return `${config.WORKER_CONSUMER_NAME}:${hostname()}:${process.pid}`;
}

export interface WorkerHealthSnapshot {
  readonly sqs: ConsumerHealth;
  readonly queueConfigured: boolean;
  readonly dlqConfigured: boolean;
  readonly consumerName: string;
  readonly concurrency: number;
}

export interface HealthSource {
  health(): ConsumerHealth;
}

/**
 * Logs a readiness snapshot on an interval.
 *
 * The worker has no inbound listener (its task definition exposes no port), so
 * readiness is reported to CloudWatch instead of an HTTP probe. The snapshot is
 * derived from consumer state, never from "the last poll succeeded": during
 * shutdown it flips to `stopping` immediately, even if a 20-second long poll is
 * still waiting for the queue to answer.
 */
@Injectable()
export class SqsListener implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @Inject(SQS_SERVICE) private readonly source: HealthSource,
    @Inject(WORKER_CONFIG) private readonly config: WorkerConfig,
  ) {}

  onApplicationBootstrap(): void {
    this.logSnapshot('worker.started');
    if (this.config.WORKER_HEALTH_LOG_INTERVAL_MS <= 0) return;
    this.timer = setInterval(() => {
      this.logSnapshot('worker.health');
    }, this.config.WORKER_HEALTH_LOG_INTERVAL_MS);
    this.timer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  snapshot(): WorkerHealthSnapshot {
    return {
      sqs: this.source.health(),
      queueConfigured: Boolean(this.config.SQS_DOMAIN_JOBS_QUEUE_URL),
      dlqConfigured: Boolean(this.config.SQS_DOMAIN_JOBS_DLQ_URL),
      consumerName: this.config.WORKER_CONSUMER_NAME,
      concurrency: this.config.WORKER_CONCURRENCY,
    };
  }

  private logSnapshot(event: string): void {
    const snapshot = this.snapshot();
    const line = JSON.stringify({
      level: snapshot.sqs.ready ? 'info' : 'warn',
      event,
      ts: new Date().toISOString(),
      ...snapshot,
    });
    if (snapshot.sqs.ready) console.log(line);
    else console.warn(line);
  }
}
