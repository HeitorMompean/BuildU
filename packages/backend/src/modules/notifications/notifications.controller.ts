import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Put,
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthenticatedEndpoint, Idempotent, contractSeam } from '../operations/dto/api-contract.js';
import {
  NotificationDeviceDto, NotificationPreferencesDto, RegisterDeviceDto, UpdateNotificationPreferencesDto,
} from './dto/notifications.dto.js';

/** Push device and notification-preference contracts. Tokens are write-only. */
@ApiTags('notifications')
@Controller('v1')
export class NotificationsController {
  @Put('notification-devices/:id')
  @AuthenticatedEndpoint('customer')
  @Idempotent()
  @ApiOperation({ operationId: 'registerNotificationDevice', summary: 'Register or refresh a push device (token never returned)' })
  @ApiOkResponse({ type: NotificationDeviceDto })
  registerNotificationDevice(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: RegisterDeviceDto,
  ): NotificationDeviceDto { void id; void body; contractSeam('PUT /v1/notification-devices/{id}'); }

  @Delete('notification-devices/:id')
  @AuthenticatedEndpoint('customer')
  @Idempotent()
  @ApiOperation({ operationId: 'unregisterNotificationDevice', summary: 'Stop delivering push notifications to a device' })
  @ApiNoContentResponse({ description: 'Device unregistered.' })
  unregisterNotificationDevice(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ): void { void id; contractSeam('DELETE /v1/notification-devices/{id}'); }

  @Get('notification-preferences')
  @AuthenticatedEndpoint('customer')
  @ApiOperation({ operationId: 'getNotificationPreferences', summary: 'Get notification channel preferences' })
  @ApiOkResponse({ type: NotificationPreferencesDto })
  getNotificationPreferences(): NotificationPreferencesDto { contractSeam('GET /v1/notification-preferences'); }

  @Patch('notification-preferences')
  @AuthenticatedEndpoint('customer')
  @ApiOperation({ operationId: 'updateNotificationPreferences', summary: 'Update notification channel preferences' })
  @ApiOkResponse({ type: NotificationPreferencesDto })
  updateNotificationPreferences(@Body() body: UpdateNotificationPreferencesDto): NotificationPreferencesDto {
    void body; contractSeam('PATCH /v1/notification-preferences');
  }
}
