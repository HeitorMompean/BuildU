import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthenticatedEndpoint, Idempotent, contractSeam } from '../operations/dto/api-contract.js';
import {
  AdminUserDto, AdminUserPageDto, AdminUserQueryDto, AuditPageDto, AuditQueryDto,
  ConsentDto, ConsentRequestDto, DeletionAcceptedDto, MeDto, UpdateAdminUserDto, UpdateMeDto,
} from './dto/identity.dto.js';

/** Identity contracts: own account plus the admin user directory. */
@ApiTags('identity')
@Controller('v1')
export class IdentityController {
  @Get('me')
  @AuthenticatedEndpoint('customer')
  @ApiOperation({ operationId: 'getMe', summary: 'Get the authenticated account' })
  @ApiOkResponse({ type: MeDto })
  getMe(): MeDto { contractSeam('GET /v1/me'); }

  @Patch('me')
  @AuthenticatedEndpoint('customer')
  @ApiOperation({ operationId: 'updateMe', summary: 'Update display name, phone, locale, or timezone' })
  @ApiOkResponse({ type: MeDto })
  updateMe(@Body() body: UpdateMeDto): MeDto { void body; contractSeam('PATCH /v1/me'); }

  @Post('me/consents')
  @AuthenticatedEndpoint('customer')
  @Idempotent()
  @ApiOperation({ operationId: 'recordMyConsent', summary: 'Record acceptance or withdrawal of a consent document' })
  @ApiOkResponse({ type: ConsentDto })
  recordMyConsent(@Body() body: ConsentRequestDto): ConsentDto { void body; contractSeam('POST /v1/me/consents'); }

  @Delete('me')
  @AuthenticatedEndpoint('customer')
  @Idempotent()
  @ApiOperation({ operationId: 'requestMyDeletion', summary: 'Request account deletion (schedules, does not delete immediately)' })
  @ApiOkResponse({ type: DeletionAcceptedDto })
  requestMyDeletion(): DeletionAcceptedDto { contractSeam('DELETE /v1/me'); }

  @Get('admin/users')
  @AuthenticatedEndpoint('admin', ['users:read'])
  @ApiOperation({ operationId: 'adminListUsers', summary: 'List user accounts' })
  @ApiOkResponse({ type: AdminUserPageDto })
  adminListUsers(@Query() query: AdminUserQueryDto): AdminUserPageDto { void query; contractSeam('GET /v1/admin/users'); }

  @Get('admin/users/:id')
  @AuthenticatedEndpoint('admin', ['users:read'])
  @ApiOperation({ operationId: 'adminGetUser', summary: 'Get a user account' })
  @ApiOkResponse({ type: AdminUserDto })
  adminGetUser(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): AdminUserDto {
    void id; contractSeam('GET /v1/admin/users/{id}');
  }

  @Patch('admin/users/:id')
  @AuthenticatedEndpoint('admin', ['users:manage'])
  @ApiOperation({ operationId: 'adminUpdateUserStatus', summary: 'Suspend or reinstate an account (reason required, audited)' })
  @ApiOkResponse({ type: AdminUserDto })
  adminUpdateUserStatus(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: UpdateAdminUserDto,
  ): AdminUserDto { void id; void body; contractSeam('PATCH /v1/admin/users/{id}'); }

  // The audit module has no registered controller on this base and module
  // registration is outside the R04-G lease, so the read-only admin audit
  // contract is exposed here until that module gains a controller. There is
  // no audit mutation route anywhere: audit rows are append-only.
  @Get('admin/audit')
  @AuthenticatedEndpoint('admin', ['audit:read'])
  @ApiOperation({ operationId: 'adminListAudit', summary: 'Read append-only audit entries (never mutable)' })
  @ApiOkResponse({ type: AuditPageDto })
  adminListAudit(@Query() query: AuditQueryDto): AuditPageDto { void query; contractSeam('GET /v1/admin/audit'); }
}
