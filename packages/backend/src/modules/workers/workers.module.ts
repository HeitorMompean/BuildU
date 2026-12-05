import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { WorkersController } from './workers.controller.js';
import { WorkersService } from './workers.service.js';
import { WorkersRepository } from './workers.repository.js';

@Module({
  imports: [AuditModule],
  controllers: [WorkersController],
  providers: [WorkersService, WorkersRepository],
  exports: [WorkersService],
})
export class WorkersModule {}
