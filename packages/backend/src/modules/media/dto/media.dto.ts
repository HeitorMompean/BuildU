import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';

import { CursorQueryDto, PageMetaDto, VersionedRequestDto } from '../../operations/dto/api-contract.js';

export const MEDIA_STATUSES = ['quarantine', 'processing', 'ready', 'rejected', 'deleted'] as const;
export const MEDIA_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MEDIA_PURPOSES = ['job_photo', 'worker_document', 'dispute_evidence'] as const;

export class CreateUploadDto {
  @ApiProperty({ enum: MEDIA_CONTENT_TYPES })
  @IsIn(MEDIA_CONTENT_TYPES) contentType!: (typeof MEDIA_CONTENT_TYPES)[number];

  @ApiProperty({ minimum: 1, maximum: 10485760, description: 'Declared size in bytes; re-verified on completion.' })
  @Type(() => Number) @IsInt() @Min(1) @Max(10 * 1024 * 1024) byteSize!: number;

  @ApiProperty({ pattern: '^[a-f0-9]{64}$' })
  @IsString() @Matches(/^[a-f0-9]{64}$/) checksumSha256!: string;

  @ApiProperty({ enum: MEDIA_PURPOSES })
  @IsIn(MEDIA_PURPOSES) purpose!: (typeof MEDIA_PURPOSES)[number];
}

/** Short-lived, single-object upload instructions; never a public bucket URL. */
export class UploadTicketDto {
  @ApiProperty({ format: 'uuid' }) mediaId!: string;
  @ApiProperty() uploadUrl!: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } }) requiredHeaders!: Record<string, string>;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class CompleteUploadDto extends VersionedRequestDto {}

export class MediaAssetDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) ownerId!: string;
  @ApiProperty({ enum: MEDIA_PURPOSES }) purpose!: (typeof MEDIA_PURPOSES)[number];
  @ApiProperty({ enum: MEDIA_STATUSES }) status!: (typeof MEDIA_STATUSES)[number];
  @ApiProperty({ enum: MEDIA_CONTENT_TYPES }) contentType!: (typeof MEDIA_CONTENT_TYPES)[number];
  @ApiProperty() byteSize!: number;
  @ApiProperty({ pattern: '^[a-f0-9]{64}$' }) checksumSha256!: string;
  @ApiProperty({ format: 'date-time', nullable: true }) readyAt!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class MediaDownloadDto {
  @ApiProperty({ description: 'Short-lived download URL.' }) url!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class AdminMediaQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ enum: MEDIA_STATUSES })
  @IsOptional() @IsIn(MEDIA_STATUSES) status?: (typeof MEDIA_STATUSES)[number];

  @ApiPropertyOptional({ enum: MEDIA_PURPOSES })
  @IsOptional() @IsIn(MEDIA_PURPOSES) purpose?: (typeof MEDIA_PURPOSES)[number];
}

export class AdminMediaPageDto extends PageMetaDto {
  @ApiProperty({ type: () => [MediaAssetDto] }) items!: MediaAssetDto[];
}

export class MediaModerationDto extends VersionedRequestDto {
  @ApiProperty({ enum: ['approve', 'reject'] })
  @IsIn(['approve', 'reject']) decision!: 'approve' | 'reject';

  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}
