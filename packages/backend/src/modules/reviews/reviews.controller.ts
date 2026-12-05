import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthenticatedEndpoint, Idempotent, PublicEndpoint, contractSeam } from '../operations/dto/api-contract.js';
import {
  AdminReviewDto, AdminReviewPageDto, CreateReviewDto, ReviewDto, ReviewModerationDto,
  ReviewPageDto, ReviewQueryDto,
} from './dto/reviews.dto.js';

/** Review contracts: one review per booking/reviewer, no self-reviews. */
@ApiTags('reviews')
@Controller('v1')
export class ReviewsController {
  @Post('bookings/:id/review')
  @AuthenticatedEndpoint('customer')
  @Idempotent()
  @ApiOperation({ operationId: 'createBookingReview', summary: 'Review the worker after a completed booking' })
  @ApiCreatedResponse({ type: ReviewDto })
  createBookingReview(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: CreateReviewDto,
  ): ReviewDto { void id; void body; contractSeam('POST /v1/bookings/{id}/review'); }

  @Get('workers/:id/reviews')
  @PublicEndpoint()
  @ApiOperation({ operationId: 'listWorkerReviews', summary: 'Public list of visible reviews for a worker' })
  @ApiOkResponse({ type: ReviewPageDto })
  listWorkerReviews(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query() query: ReviewQueryDto,
  ): ReviewPageDto { void id; void query; contractSeam('GET /v1/workers/{id}/reviews'); }

  @Get('admin/reviews')
  @AuthenticatedEndpoint('admin', ['reviews:moderate'])
  @ApiOperation({ operationId: 'adminListReviews', summary: 'List reviews including hidden ones' })
  @ApiOkResponse({ type: AdminReviewPageDto })
  adminListReviews(@Query() query: ReviewQueryDto): AdminReviewPageDto {
    void query; contractSeam('GET /v1/admin/reviews');
  }

  @Post('admin/reviews/:id/moderation')
  @AuthenticatedEndpoint('admin', ['reviews:moderate'])
  @Idempotent()
  @ApiOperation({ operationId: 'adminModerateReview', summary: 'Hide or restore a review (reason required, audited)' })
  @ApiOkResponse({ type: AdminReviewDto })
  adminModerateReview(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: ReviewModerationDto,
  ): AdminReviewDto { void id; void body; contractSeam('POST /v1/admin/reviews/{id}/moderation'); }
}
