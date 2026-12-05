import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthenticatedEndpoint, Idempotent, contractSeam } from '../operations/dto/api-contract.js';
import {
  AdminMediaPageDto, AdminMediaQueryDto, CompleteUploadDto, CreateUploadDto, MediaAssetDto,
  MediaDownloadDto, MediaModerationDto, UploadTicketDto,
} from './dto/media.dto.js';

/**
 * Media contracts. Uploads are quarantined until processed; downloads are
 * always short-lived and ownership-checked. Random object keys are never
 * accepted from the client.
 */
@ApiTags('media')
@Controller('v1')
export class MediaController {
  @Post('media/uploads')
  @AuthenticatedEndpoint('participant')
  @Idempotent()
  @ApiOperation({ operationId: 'createMediaUpload', summary: 'Reserve a quarantined media object and get upload instructions' })
  @ApiCreatedResponse({ type: UploadTicketDto })
  createMediaUpload(@Body() body: CreateUploadDto): UploadTicketDto {
    void body; contractSeam('POST /v1/media/uploads');
  }

  @Post('media/:id/complete')
  @AuthenticatedEndpoint('participant')
  @Idempotent()
  @ApiOperation({ operationId: 'completeMediaUpload', summary: 'Confirm upload completion; processing starts asynchronously' })
  @ApiOkResponse({ type: MediaAssetDto })
  completeMediaUpload(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: CompleteUploadDto,
  ): MediaAssetDto { void id; void body; contractSeam('POST /v1/media/{id}/complete'); }

  @Get('media/:id/download')
  @AuthenticatedEndpoint('participant')
  @ApiOperation({ operationId: 'getMediaDownload', summary: 'Get a short-lived download URL for a ready asset' })
  @ApiOkResponse({ type: MediaDownloadDto })
  getMediaDownload(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): MediaDownloadDto {
    void id; contractSeam('GET /v1/media/{id}/download');
  }

  @Get('admin/media')
  @AuthenticatedEndpoint('admin', ['media:read'])
  @ApiOperation({ operationId: 'adminListMedia', summary: 'List media assets' })
  @ApiOkResponse({ type: AdminMediaPageDto })
  adminListMedia(@Query() query: AdminMediaQueryDto): AdminMediaPageDto {
    void query; contractSeam('GET /v1/admin/media');
  }

  @Post('admin/media/:id/moderation')
  @AuthenticatedEndpoint('admin', ['media:moderate'])
  @Idempotent()
  @ApiOperation({ operationId: 'adminModerateMedia', summary: 'Approve or reject a quarantined asset (reason required, audited)' })
  @ApiOkResponse({ type: MediaAssetDto })
  adminModerateMedia(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: MediaModerationDto,
  ): MediaAssetDto { void id; void body; contractSeam('POST /v1/admin/media/{id}/moderation'); }
}
