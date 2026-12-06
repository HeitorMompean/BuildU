import { Injectable } from '@nestjs/common';

import { InboxService } from '../../reliability/inbox/inbox.service.js';
import { OutboxService } from '../../reliability/outbox/outbox.service.js';
import { SchedulerService } from '../../reliability/scheduling/scheduler.service.js';

export interface OperationsBacklog {
  readonly outboxPending: number;
  readonly scheduledDue: number;
  readonly inboxFailed: number;
}

/**
 * Operational read model for reliability health. It is deliberately read-only:
 * operators inspect backlog here and trigger a scan through the scheduler
 * endpoint, not by editing rows.
 */
@Injectable()
export class OperationsService {
  constructor(
    private readonly outbox: OutboxService,
    private readonly scheduler: SchedulerService,
    private readonly inbox: InboxService,
  ) {}

  async backlog(): Promise<OperationsBacklog> {
    const [outboxPending, scheduledDue, inboxFailed] = await Promise.all([
      this.outbox.pendingCount(),
      this.scheduler.dueCount(),
      this.inbox.failedCount(),
    ]);
    return { outboxPending, scheduledDue, inboxFailed };
  }
}
