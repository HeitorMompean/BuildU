import { Module } from '@nestjs/common';

import { CLOCK, SystemClock } from '../../reliability/clock.js';
import { InboxRepository } from '../../reliability/inbox/inbox.repository.js';
import { InboxService } from '../../reliability/inbox/inbox.service.js';
import { OutboxRepository } from '../../reliability/outbox/outbox.repository.js';
import { OutboxService } from '../../reliability/outbox/outbox.service.js';
import { SchedulerRepository } from '../../reliability/scheduling/scheduler.repository.js';
import { SchedulerService } from '../../reliability/scheduling/scheduler.service.js';
import { OperationsService } from './operations.service.js';
import { ReconciliationService } from './reconciliation.service.js';

/**
 * Reliability composition: the outbox, scheduler and inbox are exported so
 * feature modules can enqueue events inside their own transactions. The
 * database handle is bound once by the composition root through
 * `DATABASE_CONNECTION`; this module never creates a pool.
 */
@Module({
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    OutboxRepository,
    OutboxService,
    SchedulerRepository,
    SchedulerService,
    InboxRepository,
    InboxService,
    OperationsService,
    ReconciliationService,
  ],
  exports: [OperationsService, SchedulerService, OutboxService, InboxService],
})
export class OperationsModule {}
