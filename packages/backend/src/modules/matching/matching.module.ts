import { Module } from '@nestjs/common';

import { MatchingController } from './matching.controller.js';
import { MatchingRepository } from './matching.repository.js';
import { MatchingService } from './matching.service.js';
import { RankingService } from './ranking.service.js';

@Module({
  controllers: [MatchingController],
  providers: [MatchingService, MatchingRepository, RankingService],
  exports: [MatchingService, RankingService],
})
export class MatchingModule {}
