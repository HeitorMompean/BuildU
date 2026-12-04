import {
  Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthenticatedEndpoint, Idempotent, contractSeam } from '../operations/dto/api-contract.js';
import {
  AdminJobDto, AdminJobPageDto, AdminJobQueryDto, CancelJobDto, CreateJobDto,
  JobDto, JobPageDto, JobQueryDto, UpdateJobDto,
} from './dto/jobs.dto.js';

/** Job contracts. Only the owning customer (or an admin) may mutate a job. */
@ApiTags('jobs')
@Controller('v1')
export class JobsController {
  @Post('jobs')
  @AuthenticatedEndpoint('customer')
  @Idempotent()
  @ApiOperation({ operationId: 'createJob', summary: 'Create a job request from a catalog service' })
  @ApiCreatedResponse({ type: JobDto })
  createJob(@Body() body: CreateJobDto): JobDto { void body; contractSeam('POST /v1/jobs'); }

  @Get('jobs')
  @AuthenticatedEndpoint('customer')
  @ApiOperation({ operationId: 'listMyJobs', summary: 'List jobs owned by the caller (or assigned, for workers)' })
  @ApiOkResponse({ type: JobPageDto })
  listMyJobs(@Query() query: JobQueryDto): JobPageDto { void query; contractSeam('GET /v1/jobs'); }

  @Get('jobs/:id')
  @AuthenticatedEndpoint('participant')
  @ApiOperation({ operationId: 'getJob', summary: 'Get a job; exact location only for owner, booked worker, admin' })
  @ApiOkResponse({ type: JobDto })
  getJob(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): JobDto {
    void id; contractSeam('GET /v1/jobs/{id}');
  }

  @Patch('jobs/:id')
  @AuthenticatedEndpoint('customer')
  @ApiOperation({ operationId: 'updateJob', summary: 'Edit an unbooked job (optimistic concurrency)' })
  @ApiOkResponse({ type: JobDto })
  updateJob(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: UpdateJobDto,
  ): JobDto { void id; void body; contractSeam('PATCH /v1/jobs/{id}'); }

  @Post('jobs/:id/cancel')
  @AuthenticatedEndpoint('customer')
  @Idempotent()
  @ApiOperation({ operationId: 'cancelJob', summary: 'Cancel a job and resolve outstanding opportunities/quotes' })
  @ApiOkResponse({ type: JobDto })
  cancelJob(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: CancelJobDto,
  ): JobDto { void id; void body; contractSeam('POST /v1/jobs/{id}/cancel'); }

  @Get('admin/jobs')
  @AuthenticatedEndpoint('admin', ['jobs:read'])
  @ApiOperation({ operationId: 'adminListJobs', summary: 'List jobs for operations (no private addresses)' })
  @ApiOkResponse({ type: AdminJobPageDto })
  adminListJobs(@Query() query: AdminJobQueryDto): AdminJobPageDto {
    void query; contractSeam('GET /v1/admin/jobs');
  }

  @Get('admin/jobs/:id')
  @AuthenticatedEndpoint('admin', ['jobs:read'])
  @ApiOperation({ operationId: 'adminGetJob', summary: 'Get a job for operations' })
  @ApiOkResponse({ type: AdminJobDto })
  adminGetJob(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): AdminJobDto {
    void id; contractSeam('GET /v1/admin/jobs/{id}');
  }
}
