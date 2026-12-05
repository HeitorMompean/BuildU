import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { IdentityController } from './identity.controller.js';
import { IdentityService } from './identity.service.js';
import { IdentityRepository } from './identity.repository.js';

/**
 * `DATABASE_CONNECTION` is bound by the composition root. This module stays
 * free of a private pool: `database/connection.ts` owns the single Kysely
 * instance and every repository receives it.
 */
@Module({
  imports: [AuditModule],
  controllers: [IdentityController],
  providers: [IdentityService, IdentityRepository],
  exports: [IdentityService],
})
export class IdentityModule {}
