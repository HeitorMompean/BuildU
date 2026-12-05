import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { InboxService } from '@hs/backend/src/reliability/inbox/inbox.service.js';
import {
  SqsService,
  type HandlerRegistry,
  type SqsConsumerOptions,
} from '@hs/backend/src/reliability/sqs/sqs.service.js';
import {
  INBOX_DELIVERER,
  SQS_CONSUMER_OPTIONS,
  SQS_HANDLERS,
  SQS_TRANSPORT,
} from '@hs/backend/src/reliability/sqs/tokens.js';
import type { SqsQueueTransport } from '@hs/backend/src/reliability/sqs/transport.js';
// Deep imports match the rest of the repository: `@hs/backend`'s package entry
// points at dist/index.js, which is not built when tests run from source.
import { OperationsModule } from '@hs/backend/src/modules/operations/operations.module.js';
import { QuotesModule } from '@hs/backend/src/modules/quotes/quotes.module.js';

import { loadWorkerConfig, type WorkerConfig } from './config.js';
import { databaseProviders } from './database.js';
import { MessageHandler } from './message-handler.js';
import {
  consumerOptionsFromConfig,
  createQueueTransport,
  SQS_SERVICE,
  SqsListener,
  WORKER_CONFIG,
} from './sqs-listener.js';

/**
 * Thin composition root for the SQS consumer. It binds the pool, the inbox,
 * the queue transport and the handler registry; business behavior stays in
 * `@hs/backend`. There is no HTTP server and no business logic here.
 */
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), OperationsModule, QuotesModule],
  providers: [
    { provide: WORKER_CONFIG, useFactory: (): WorkerConfig => loadWorkerConfig() },
    ...databaseProviders,
    { provide: INBOX_DELIVERER, useExisting: InboxService },
    MessageHandler,
    {
      provide: SQS_HANDLERS,
      useFactory: (handler: MessageHandler) => handler.handlers,
      inject: [MessageHandler],
    },
    {
      provide: SQS_TRANSPORT,
      useFactory: createQueueTransport,
      inject: [WORKER_CONFIG],
    },
    {
      provide: SQS_CONSUMER_OPTIONS,
      useFactory: consumerOptionsFromConfig,
      inject: [WORKER_CONFIG],
    },
    {
      provide: SQS_SERVICE,
      useFactory: (
        transport: SqsQueueTransport,
        inbox: InboxService,
        handlers: HandlerRegistry,
        options: SqsConsumerOptions,
        config: WorkerConfig,
      ) =>
        new SqsService(transport, inbox, handlers, {
          ...options,
          autostart: config.WORKER_AUTOSTART === 'true',
        }),
      inject: [SQS_TRANSPORT, INBOX_DELIVERER, SQS_HANDLERS, SQS_CONSUMER_OPTIONS, WORKER_CONFIG],
    },
    { provide: SqsService, useExisting: SQS_SERVICE },
    SqsListener,
  ],
  exports: [SqsService],
})
export class WorkerModule {}
