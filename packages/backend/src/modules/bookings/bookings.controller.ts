import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthenticatedEndpoint, Idempotent, contractSeam } from '../operations/dto/api-contract.js';
import {
  BookingDto, BookingPageDto, BookingQueryDto, BookingTransitionDto, CancelBookingDto,
} from './dto/bookings.dto.js';

/**
 * Booking lifecycle contracts. Customer and worker are both participants, so
 * every handler re-checks that the caller is one of the two parties.
 */
@ApiTags('bookings')
@Controller('v1')
export class BookingsController {
  @Get('bookings')
  @AuthenticatedEndpoint('participant')
  @ApiOperation({ operationId: 'listBookings', summary: 'List bookings where the caller is customer or worker' })
  @ApiOkResponse({ type: BookingPageDto })
  listBookings(@Query() query: BookingQueryDto): BookingPageDto {
    void query; contractSeam('GET /v1/bookings');
  }

  @Get('bookings/:id')
  @AuthenticatedEndpoint('participant')
  @ApiOperation({ operationId: 'getBooking', summary: 'Get a booking where the caller is a participant' })
  @ApiOkResponse({ type: BookingDto })
  getBooking(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): BookingDto {
    void id; contractSeam('GET /v1/bookings/{id}');
  }

  @Post('bookings/:id/start')
  @AuthenticatedEndpoint('participant')
  @Idempotent()
  @ApiOperation({ operationId: 'startBooking', summary: 'Worker starts a scheduled booking' })
  @ApiOkResponse({ type: BookingDto })
  startBooking(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: BookingTransitionDto,
  ): BookingDto { void id; void body; contractSeam('POST /v1/bookings/{id}/start'); }

  @Post('bookings/:id/complete')
  @AuthenticatedEndpoint('participant')
  @Idempotent()
  @ApiOperation({ operationId: 'completeBooking', summary: 'Worker completes an in-progress booking' })
  @ApiOkResponse({ type: BookingDto })
  completeBooking(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: BookingTransitionDto,
  ): BookingDto { void id; void body; contractSeam('POST /v1/bookings/{id}/complete'); }

  @Post('bookings/:id/cancel')
  @AuthenticatedEndpoint('participant')
  @Idempotent()
  @ApiOperation({ operationId: 'cancelBooking', summary: 'Cancel a pending or scheduled booking with a reason' })
  @ApiOkResponse({ type: BookingDto })
  cancelBooking(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: CancelBookingDto,
  ): BookingDto { void id; void body; contractSeam('POST /v1/bookings/{id}/cancel'); }
}
