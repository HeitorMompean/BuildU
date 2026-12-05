import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength,
} from 'class-validator';

/** Device tokens are write-only: no response ever echoes them back. */
export class RegisterDeviceDto {
  @ApiProperty({ enum: ['ios', 'android'] })
  @IsIn(['ios', 'android']) platform!: 'ios' | 'android';

  @ApiProperty({ minLength: 32, maxLength: 512, description: 'Push token; stored encrypted/hashed, never returned.' })
  @IsString() @MinLength(32) @MaxLength(512) token!: string;

  @ApiProperty({ example: '1.4.0' })
  @IsString() @MaxLength(32) appVersion!: string;

  @ApiPropertyOptional({ example: 'en-GB' })
  @IsOptional() @IsString() @MaxLength(16) locale?: string;
}

export class NotificationDeviceDto {
  @ApiProperty({ format: 'uuid', description: 'Client-generated device id.' }) id!: string;
  @ApiProperty({ enum: ['ios', 'android'] }) platform!: 'ios' | 'android';
  @ApiProperty({ example: '1.4.0' }) appVersion!: string;
  @ApiProperty({ format: 'date-time' }) registeredAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class QuietHoursDto {
  @ApiProperty({ minimum: 0, maximum: 1439 })
  @IsInt() @Min(0) @Max(1439) startMinute!: number;

  @ApiProperty({ minimum: 1, maximum: 1440 })
  @IsInt() @Min(1) @Max(1440) endMinute!: number;

  @ApiProperty({ example: 'Europe/London' })
  @IsString() @MaxLength(64) timezone!: string;
}

export class NotificationPreferencesDto {
  @ApiProperty() pushEnabled!: boolean;
  @ApiProperty() emailEnabled!: boolean;
  @ApiProperty({ description: 'Marketing requires explicit consent.' }) marketingEnabled!: boolean;
  @ApiProperty({ type: QuietHoursDto, nullable: true }) quietHours!: QuietHoursDto | null;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class UpdateNotificationPreferencesDto {
  @ApiPropertyOptional()
  @IsOptional() @IsBoolean() pushEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional() @IsBoolean() emailEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional() @IsBoolean() marketingEnabled?: boolean;

  @ApiPropertyOptional({ type: QuietHoursDto, nullable: true })
  @IsOptional() @Type(() => QuietHoursDto) quietHours?: QuietHoursDto | null;

  @ApiProperty({ minimum: 1 })
  @Type(() => Number) @IsInt() @Min(1) version!: number;
}
