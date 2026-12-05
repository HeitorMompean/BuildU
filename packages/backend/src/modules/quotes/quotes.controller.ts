import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthenticatedEndpoint, Idempotent, contractSeam } from '../operations/dto/api-contract.js';
import {
  AcceptQuoteDto, AdminQuoteDto, AdminQuotePageDto, AdminQuoteQueryDto, CreateQuoteDto,
  QuoteAcceptedDto, QuoteDto, QuotePageDto, QuoteQueryDto, RejectQuoteDto, WithdrawQuoteDto,
} from './dto/quotes.dto.js';

/**
 * Quote contracts. Submission is worker-only; selection is customer-only; a
 * quote is immutable after submission except for controlled status changes.
 */
@ApiTags('quotes')
@Controller('v1')
export class QuotesController {
  @Post('worker/jobs/:jobId/quotes')
  @AuthenticatedEndpoint('worker')
  @Idempotent()
  @ApiOperation({ operationId: 'submitQuote', summary: 'Submit a quote for an accepted opportunity' })
  @ApiCreatedResponse({ type: QuoteDto })
  submitQuote(
    @Param('jobId', new ParseUUIDPipe({ version: '4' })) jobId: string,
    @Body() body: CreateQuoteDto,
  ): QuoteDto { void jobId; void body; contractSeam('POST /v1/worker/jobs/{jobId}/quotes'); }

  @Get('jobs/:id/quotes')
  @AuthenticatedEndpoint('customer')
  @ApiOperation({ operationId: 'listJobQuotes', summary: 'List quotes submitted for a job owned by the caller' })
  @ApiOkResponse({ type: QuotePageDto })
  listJobQuotes(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query() query: QuoteQueryDto,
  ): QuotePageDto { void id; void query; contractSeam('GET /v1/jobs/{id}/quotes'); }

  @Get('quotes/:id')
  @AuthenticatedEndpoint('participant')
  @ApiOperation({ operationId: 'getQuote', summary: 'Get a quote (owning customer or quoting worker only)' })
  @ApiOkResponse({ type: QuoteDto })
  getQuote(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): QuoteDto {
    void id; contractSeam('GET /v1/quotes/{id}');
  }

  @Post('quotes/:id/accept')
  @AuthenticatedEndpoint('customer')
  @Idempotent()
  @ApiOperation({ operationId: 'acceptQuote', summary: 'Accept a quote and create the booking (serialised, idempotent)' })
  @ApiOkResponse({ type: QuoteAcceptedDto })
  acceptQuote(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: AcceptQuoteDto,
  ): QuoteAcceptedDto { void id; void body; contractSeam('POST /v1/quotes/{id}/accept'); }

  @Post('quotes/:id/reject')
  @AuthenticatedEndpoint('customer')
  @Idempotent()
  @ApiOperation({ operationId: 'rejectQuote', summary: 'Reject a submitted quote' })
  @ApiOkResponse({ type: QuoteDto })
  rejectQuote(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: RejectQuoteDto,
  ): QuoteDto { void id; void body; contractSeam('POST /v1/quotes/{id}/reject'); }

  @Post('quotes/:id/withdraw')
  @AuthenticatedEndpoint('worker')
  @Idempotent()
  @ApiOperation({ operationId: 'withdrawQuote', summary: 'Withdraw a submitted quote before it is decided' })
  @ApiOkResponse({ type: QuoteDto })
  withdrawQuote(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: WithdrawQuoteDto,
  ): QuoteDto { void id; void body; contractSeam('POST /v1/quotes/{id}/withdraw'); }

  @Get('admin/quotes')
  @AuthenticatedEndpoint('admin', ['jobs:read'])
  @ApiOperation({ operationId: 'adminListQuotes', summary: 'List quotes for operations' })
  @ApiOkResponse({ type: AdminQuotePageDto })
  adminListQuotes(@Query() query: AdminQuoteQueryDto): AdminQuotePageDto {
    void query; contractSeam('GET /v1/admin/quotes');
  }

  @Get('admin/quotes/:id')
  @AuthenticatedEndpoint('admin', ['jobs:read'])
  @ApiOperation({ operationId: 'adminGetQuote', summary: 'Get a quote for operations' })
  @ApiOkResponse({ type: AdminQuoteDto })
  adminGetQuote(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): AdminQuoteDto {
    void id; contractSeam('GET /v1/admin/quotes/{id}');
  }
}
