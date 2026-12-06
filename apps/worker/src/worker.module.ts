import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import {
  INBOX_DELIVERER,
  InboxService,
  OperationsModule,
  QuotesModule,
  SQS_CONSUMER_OPTIONS,
  SQS_HANDLERS,
  SQS_TRANSPORT,
  SqsService,
  type HandlerRegistry,
  type SqsConsumerOptions,
  type SqsQueueTransport,
} from '@hs/backend';

import { loadWorkerConfig, type WorkerConfig } from './config.js';
import { WorkerDatabaseModule } from './database.js';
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
  imports: [ConfigModule.forRoot({ isGlobal: true }), WorkerDatabaseModule, OperationsModule, QuotesModule],
  providers: [
    { provide: WORKER_CONFIG, useFactory: (): WorkerConfig => loadWorkerConfig() },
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
