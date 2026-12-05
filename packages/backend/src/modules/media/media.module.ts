import { Module } from '@nestjs/common';

import { StorageService } from '../../providers/storage/storage.service.js';
import { STORAGE_PORT } from '../../providers/storage/storage.port.js';
import { AuditModule } from '../audit/audit.module.js';
import { MediaController } from './media.controller.js';
import { MediaRepository } from './media.repository.js';
import { MEDIA_CLOCK, MediaService } from './media.service.js';

@Module({
  imports: [AuditModule],
  controllers: [MediaController],
  providers: [
    MediaService,
    MediaRepository,
    { provide: STORAGE_PORT, useClass: StorageService },
    { provide: MEDIA_CLOCK, useValue: () => new Date() },
  ],
  exports: [MediaService],
})
export class MediaModule {}
