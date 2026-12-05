import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthenticatedEndpoint, Idempotent, contractSeam } from '../operations/dto/api-contract.js';
import {
  AcceptOpportunityDto, DeclineOpportunityDto, OpportunityAcceptedDto,
  OpportunityDeclinedDto, OpportunityPageDto, OpportunityQueryDto,
} from './dto/matching.dto.js';

/** Worker-facing matching contracts. Opportunities never expose addresses. */
@ApiTags('matching')
@Controller('v1')
export class MatchingController {
  @Get('worker/opportunities')
  @AuthenticatedEndpoint('worker')
  @ApiOperation({ operationId: 'listWorkerOpportunities', summary: 'List ranked job opportunities for the authenticated worker' })
  @ApiOkResponse({ type: OpportunityPageDto })
  listWorkerOpportunities(@Query() query: OpportunityQueryDto): OpportunityPageDto {
    void query; contractSeam('GET /v1/worker/opportunities');
  }

  @Post('worker/opportunities/:id/accept')
  @AuthenticatedEndpoint('worker')
  @Idempotent()
  @ApiOperation({ operationId: 'acceptOpportunity', summary: 'Accept an opportunity and open a quote submission window' })
  @ApiOkResponse({ type: OpportunityAcceptedDto })
  acceptOpportunity(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: AcceptOpportunityDto,
  ): OpportunityAcceptedDto { void id; void body; contractSeam('POST /v1/worker/opportunities/{id}/accept'); }

  @Post('worker/opportunities/:id/decline')
  @AuthenticatedEndpoint('worker')
  @Idempotent()
  @ApiOperation({ operationId: 'declineOpportunity', summary: 'Decline an opportunity (idempotent)' })
  @ApiOkResponse({ type: OpportunityDeclinedDto })
  declineOpportunity(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: DeclineOpportunityDto,
  ): OpportunityDeclinedDto { void id; void body; contractSeam('POST /v1/worker/opportunities/{id}/decline'); }
}
