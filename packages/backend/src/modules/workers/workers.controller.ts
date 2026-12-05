import {
  Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthenticatedEndpoint, Idempotent, contractSeam } from '../operations/dto/api-contract.js';
import {
  AdminWorkerDto, AdminWorkerPageDto, AdminWorkerQueryDto, AvailabilityDto, AvailabilityInputDto,
  ServiceAreaInputDto, WorkerProfileDto, WorkerProfileInputDto, WorkerVerificationInputDto,
} from './dto/workers.dto.js';

/** Worker self-service contracts plus the admin verification workflow. */
@ApiTags('workers')
@Controller('v1')
export class WorkersController {
  @Get('worker/profile')
  @AuthenticatedEndpoint('worker')
  @ApiOperation({ operationId: 'getMyWorkerProfile', summary: 'Get the authenticated worker profile' })
  @ApiOkResponse({ type: WorkerProfileDto })
  getMyWorkerProfile(): WorkerProfileDto { contractSeam('GET /v1/worker/profile'); }

  @Put('worker/profile')
  @AuthenticatedEndpoint('worker')
  @Idempotent()
  @ApiOperation({ operationId: 'replaceMyWorkerProfile', summary: 'Replace display name, bio, and offered services' })
  @ApiOkResponse({ type: WorkerProfileDto })
  replaceMyWorkerProfile(@Body() body: WorkerProfileInputDto): WorkerProfileDto {
    void body; contractSeam('PUT /v1/worker/profile');
  }

  @Put('worker/service-area')
  @AuthenticatedEndpoint('worker')
  @Idempotent()
  @ApiOperation({ operationId: 'replaceMyServiceArea', summary: 'Replace the worker service area (centre + radius)' })
  @ApiOkResponse({ type: WorkerProfileDto })
  replaceMyServiceArea(@Body() body: ServiceAreaInputDto): WorkerProfileDto {
    void body; contractSeam('PUT /v1/worker/service-area');
  }

  @Get('worker/availability')
  @AuthenticatedEndpoint('worker')
  @ApiOperation({ operationId: 'getMyAvailability', summary: 'Get the weekly availability windows' })
  @ApiOkResponse({ type: AvailabilityDto })
  getMyAvailability(): AvailabilityDto { contractSeam('GET /v1/worker/availability'); }

  @Put('worker/availability')
  @AuthenticatedEndpoint('worker')
  @Idempotent()
  @ApiOperation({ operationId: 'replaceMyAvailability', summary: 'Replace weekly availability windows' })
  @ApiOkResponse({ type: AvailabilityDto })
  replaceMyAvailability(@Body() body: AvailabilityInputDto): AvailabilityDto {
    void body; contractSeam('PUT /v1/worker/availability');
  }

  @Get('admin/workers')
  @AuthenticatedEndpoint('admin', ['workers:read'])
  @ApiOperation({ operationId: 'adminListWorkers', summary: 'List worker profiles' })
  @ApiOkResponse({ type: AdminWorkerPageDto })
  adminListWorkers(@Query() query: AdminWorkerQueryDto): AdminWorkerPageDto {
    void query; contractSeam('GET /v1/admin/workers');
  }

  @Get('admin/workers/:id')
  @AuthenticatedEndpoint('admin', ['workers:read'])
  @ApiOperation({ operationId: 'adminGetWorker', summary: 'Get a worker profile' })
  @ApiOkResponse({ type: AdminWorkerDto })
  adminGetWorker(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): AdminWorkerDto {
    void id; contractSeam('GET /v1/admin/workers/{id}');
  }

  @Post('admin/workers/:id/verification')
  @AuthenticatedEndpoint('admin', ['workers:verify'])
  @Idempotent()
  @ApiOperation({ operationId: 'adminDecideWorkerVerification', summary: 'Verify, reject, or suspend a worker (reason required, audited)' })
  @ApiOkResponse({ type: AdminWorkerDto })
  adminDecideWorkerVerification(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: WorkerVerificationInputDto,
  ): AdminWorkerDto { void id; void body; contractSeam('POST /v1/admin/workers/{id}/verification'); }
}
