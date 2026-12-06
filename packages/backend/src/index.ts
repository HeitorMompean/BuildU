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

// Reliability seams consumed by the worker and API composition roots. They are
// named exports rather than star exports so the package entry stays a
// deliberate public surface: consumers resolve `@hs/backend` through
// `dist/index.js`, never through `src/`.
export { DATABASE_CONNECTION } from './modules/identity/identity.repository.js';
export {
  createDatabase,
  databaseConfigFromEnv,
  poolConfig,
  type DatabaseConfig,
  type DatabaseHandle,
} from './database/connection.js';
export { InboxService, type DeliveryOutcome } from './reliability/inbox/inbox.service.js';
export { SqsService } from './reliability/sqs/sqs.service.js';
export {
  DEFAULT_SCHEDULED_MAX_ATTEMPTS,
  DEFAULT_SCHEDULER_LEASE_MS,
  SchedulerService,
  type RunDueSummary,
  type ScheduleRequest,
  type ScheduledHandler,
} from './reliability/scheduling/scheduler.service.js';
export { QuotesService } from './modules/quotes/quotes.service.js';
