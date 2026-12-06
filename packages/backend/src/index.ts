// R01-M shell: re-export module shells. Feature rounds fill services/repositories.
export * from './config/configuration.js';
export * from './config/validation.js';
export * from './common/pagination/pagination.js';
export * from './common/errors/app-error.js';
export * from './modules/auth/auth.module.js';
export * from './modules/identity/identity.module.js';
export * from './modules/catalog/catalog.module.js';
export * from './modules/workers/workers.module.js';
export * from './modules/jobs/jobs.module.js';
export * from './modules/matching/matching.module.js';
export * from './modules/quotes/quotes.module.js';
export * from './modules/bookings/bookings.module.js';
export * from './modules/payments/payments.module.js';
export * from './modules/ledger/ledger.module.js';
export * from './modules/payouts/payouts.module.js';
export * from './modules/media/media.module.js';
export * from './modules/notifications/notifications.module.js';
export * from './modules/reviews/reviews.module.js';
export * from './modules/disputes/disputes.module.js';
export * from './modules/audit/audit.module.js';
export * from './modules/operations/operations.module.js';

// Reliability seams consumed by the SQS worker. They are named exports rather
// than star exports so the package entry stays a deliberate public surface: the
// worker resolves `@hs/backend` through `dist/index.js`, never through `src/`.
export { DATABASE_CONNECTION } from './modules/identity/identity.repository.js';
export {
  createDatabase,
  databaseConfigFromEnv,
  poolConfig,
  type DatabaseConfig,
  type DatabaseHandle,
} from './database/connection.js';
export { InboxService, type DeliveryOutcome } from './reliability/inbox/inbox.service.js';
export {
  DEFAULT_CONSUMER_OPTIONS,
  IDLE_POLL_PAUSE_MS,
  SqsService,
  type ConsumerHealth,
  type ConsumerLogEntry,
  type ConsumerLogLevel,
  type ConsumerStats,
  type ConsumerStatus,
  type ConsumerLogger,
  type EventHandler,
  type HandlerRegistry,
  type InboxDeliverer,
  type MessageDisposition,
  type SqsConsumerOptions,
} from './reliability/sqs/sqs.service.js';
export {
  INBOX_DELIVERER,
  SQS_CONSUMER_OPTIONS,
  SQS_HANDLERS,
  SQS_TRANSPORT,
} from './reliability/sqs/tokens.js';
export {
  type ChangeVisibilityRequest,
  type ReceiveRequest,
  type ReceivedMessage,
  type SqsQueueTransport,
} from './reliability/sqs/transport.js';
export { AwsSqsQueueTransport } from './reliability/sqs/aws-sqs.transport.js';
export {
  JOB_EVENT_SCHEMA_VERSION,
  MAX_MESSAGE_BYTES,
  MalformedMessageError,
  UnknownEventTypeError,
  buildEnvelope,
  parseEnvelope,
  type JobEventEnvelope,
} from './reliability/sqs/envelope.js';
export {
  DEFAULT_SCHEDULED_MAX_ATTEMPTS,
  DEFAULT_SCHEDULER_LEASE_MS,
  SchedulerService,
  type RunDueSummary,
  type ScheduleRequest,
  type ScheduledHandler,
} from './reliability/scheduling/scheduler.service.js';
export { QuotesService } from './modules/quotes/quotes.service.js';
