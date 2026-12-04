import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

import { PageMetaDto } from '../../operations/dto/api-contract.js';

export const ACCOUNT_STATUSES = ['active', 'suspended', 'deletion_requested'] as const;
export const CONSENT_TYPES = ['terms', 'privacy', 'marketing'] as const;

export class MeDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'email' }) email!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ example: 'en-GB' }) locale!: string;
  @ApiProperty({ example: 'Europe/London' }) timezone!: string;
  @ApiProperty({ enum: ACCOUNT_STATUSES }) status!: (typeof ACCOUNT_STATUSES)[number];
  @ApiProperty({ type: [String], example: ['customer'] }) roles!: string[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class UpdateMeDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 80 })
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) displayName?: string;

  @ApiPropertyOptional({ example: '+447700900123' })
  @IsOptional() @IsString() @Matches(/^\+[1-9]\d{6,14}$/) phone?: string | null;

  @ApiPropertyOptional({ example: 'en-GB' })
  @IsOptional() @IsString() @Matches(/^[a-z]{2}-[A-Z]{2}$/) locale?: string;

  @ApiPropertyOptional({ example: 'Europe/London' })
  @IsOptional() @IsString() @MaxLength(64) timezone?: string;

  @ApiProperty({ minimum: 1 }) @Type(() => Number) version!: number;
}

export class ConsentRequestDto {
  @ApiProperty({ enum: CONSENT_TYPES }) @IsIn(CONSENT_TYPES) type!: (typeof CONSENT_TYPES)[number];
  @ApiProperty({ example: '2026-01' }) @IsString() @Matches(/^\d{4}-\d{2}$/) documentVersion!: string;
  @ApiProperty({ description: 'Marketing consent may be withdrawn.' }) @IsBoolean() accepted!: boolean;
}

export class ConsentDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: CONSENT_TYPES }) type!: (typeof CONSENT_TYPES)[number];
  @ApiProperty() documentVersion!: string;
  @ApiProperty() accepted!: boolean;
  @ApiProperty({ format: 'date-time' }) recordedAt!: string;
}

export class AdminUserDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'email' }) email!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty({ enum: ACCOUNT_STATUSES }) status!: (typeof ACCOUNT_STATUSES)[number];
  @ApiProperty({ type: [String] }) roles!: string[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class AdminUserPageDto extends PageMetaDto {
  @ApiProperty({ type: () => [AdminUserDto] }) items!: AdminUserDto[];
}

export class AdminUserQueryDto {
  @ApiPropertyOptional({ enum: ACCOUNT_STATUSES })
  @IsOptional() @IsIn(ACCOUNT_STATUSES) status?: (typeof ACCOUNT_STATUSES)[number];

  @ApiPropertyOptional({ description: 'Email or display-name prefix.' })
  @IsOptional() @IsString() @MaxLength(120) query?: string;
}

export class UpdateAdminUserDto {
  @ApiProperty({ enum: ACCOUNT_STATUSES }) @IsIn(ACCOUNT_STATUSES) status!: (typeof ACCOUNT_STATUSES)[number];
  @ApiProperty({ minLength: 3, maxLength: 500 }) @IsString() @MinLength(3) @MaxLength(500) reason!: string;
  @ApiProperty({ minimum: 1 }) @Type(() => Number) version!: number;
}

export class AuditEntryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid', nullable: true }) actorId!: string | null;
  @ApiProperty({ example: 'admin.users.status_changed' }) action!: string;
  @ApiProperty() targetType!: string;
  @ApiProperty({ format: 'uuid' }) targetId!: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } }) metadata!: Record<string, string>;
  @ApiProperty({ type: String, nullable: true }) requestId!: string | null;
  @ApiProperty({ format: 'date-time' }) occurredAt!: string;
}

export class AuditPageDto extends PageMetaDto {
  @ApiProperty({ type: () => [AuditEntryDto] }) items!: AuditEntryDto[];
}

export class AuditQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional() @IsUUID() actorId?: string;

  @ApiPropertyOptional({ example: 'admin.users.status_changed' })
  @IsOptional() @IsString() @MaxLength(120) action?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional() @IsISO8601() from?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional() @IsISO8601() to?: string;
}

export class DeletionAcceptedDto {
  @ApiProperty({ enum: ['deletion_scheduled'] }) status!: 'deletion_scheduled';
  @ApiProperty({ format: 'date-time' }) scheduledFor!: string;
}
