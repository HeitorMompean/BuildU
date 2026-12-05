import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import {
  AuthenticatedEndpoint,
  Idempotent,
  contractSeam,
} from '../operations/dto/api-contract.js';
import {
  AdminDisputeQueryDto,
  CreateDisputeDto,
  DisputeDto,
  DisputePageDto,
  ResolveDisputeDto,
} from './dto/disputes.dto.js';

/** Dispute contracts. Money outcomes are recorded, never paid automatically. */
@ApiTags('disputes')
@Controller('v1')
export class DisputesController {
  @Post('bookings/:id/disputes')
  @AuthenticatedEndpoint('participant')
  @Idempotent()
  @ApiOperation({
    operationId: 'openBookingDispute',
    summary: 'Open a dispute for a completed booking',
  })
  @ApiCreatedResponse({ type: DisputeDto })
  openBookingDispute(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: CreateDisputeDto,
  ): DisputeDto {
    void id;
    void body;
    contractSeam('POST /v1/bookings/{id}/disputes');
  }

  @Get('disputes/:id')
  @AuthenticatedEndpoint('participant')
  @ApiOperation({
    operationId: 'getDispute',
    summary: 'Get a dispute where the caller is a participant',
  })
  @ApiOkResponse({ type: DisputeDto })
  getDispute(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ): DisputeDto {
    void id;
    contractSeam('GET /v1/disputes/{id}');
  }

  @Get('admin/disputes')
  @AuthenticatedEndpoint('admin', ['disputes:read'])
  @ApiOperation({ operationId: 'adminListDisputes', summary: 'List disputes' })
  @ApiOkResponse({ type: DisputePageDto })
  adminListDisputes(@Query() query: AdminDisputeQueryDto): DisputePageDto {
    void query;
    contractSeam('GET /v1/admin/disputes');
  }

  @Get('admin/disputes/:id')
  @AuthenticatedEndpoint('admin', ['disputes:read'])
  @ApiOperation({ operationId: 'adminGetDispute', summary: 'Get a dispute' })
  @ApiOkResponse({ type: DisputeDto })
  adminGetDispute(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ): DisputeDto {
    void id;
    contractSeam('GET /v1/admin/disputes/{id}');
  }

  @Post('admin/disputes/:id/resolution')
  @AuthenticatedEndpoint('admin', ['disputes:resolve'])
  @Idempotent()
  @ApiOperation({
    operationId: 'adminResolveDispute',
    summary: 'Resolve a dispute (audited; no automatic payment or refund)',
  })
  @ApiOkResponse({ type: DisputeDto })
  adminResolveDispute(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: ResolveDisputeDto,
  ): DisputeDto {
    void id;
    void body;
    contractSeam('POST /v1/admin/disputes/{id}/resolution');
  }
}
