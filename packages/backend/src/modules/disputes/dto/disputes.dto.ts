import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

import {
  CursorQueryDto,
  PageMetaDto,
  VersionedRequestDto,
} from '../../operations/dto/api-contract.js';

export const DISPUTE_STATUSES = [
  'open',
  'under_review',
  'resolved',
  'closed',
] as const;

export const DISPUTE_REASONS = [
  'not_completed',
  'quality',
  'safety',
  'payment_issue',
  'other',
] as const;

export class CreateDisputeDto {
  @ApiProperty({ enum: DISPUTE_REASONS })
  @IsIn(DISPUTE_REASONS)
  reason!: (typeof DISPUTE_REASONS)[number];

  @ApiProperty({ minLength: 20, maxLength: 4000 })
  @IsString()
  @MinLength(20)
  @MaxLength(4000)
  description!: string;

  @ApiPropertyOptional({
    type: [String],
    maxItems: 10,
    description: 'Media asset ids the caller owns; evidence is quarantined.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('4', { each: true })
  evidenceMediaIds?: string[];
}

export class DisputeEvidenceDto {
  @ApiProperty({ format: 'uuid' })
  mediaId!: string;

  @ApiProperty({ enum: ['quarantine', 'processing', 'ready', 'rejected', 'deleted'] })
  status!: string;

  @ApiProperty({ format: 'date-time' })
  attachedAt!: string;
}

export class DisputeResolutionDto {
  @ApiProperty({ enum: ['customer', 'worker', 'split', 'no_action'] })
  outcome!: 'customer' | 'worker' | 'split' | 'no_action';

  @ApiProperty()
  summary!: string;

  @ApiProperty({ format: 'date-time' })
  resolvedAt!: string;

  @ApiProperty({ format: 'uuid', description: 'Administrator who resolved it.' })
  resolvedBy!: string;
}

export class DisputeDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  bookingId!: string;

  @ApiProperty({ format: 'uuid' })
  openedBy!: string;

  @ApiProperty({ enum: DISPUTE_STATUSES })
  status!: (typeof DISPUTE_STATUSES)[number];

  @ApiProperty({ enum: DISPUTE_REASONS })
  reason!: (typeof DISPUTE_REASONS)[number];

  @ApiProperty()
  description!: string;

  @ApiProperty({ type: () => [DisputeEvidenceDto] })
  evidence!: DisputeEvidenceDto[];

  @ApiProperty({ type: DisputeResolutionDto, nullable: true })
  resolution!: DisputeResolutionDto | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty({ minimum: 1 })
  version!: number;
}

export class DisputePageDto extends PageMetaDto {
  @ApiProperty({ type: () => [DisputeDto] })
  items!: DisputeDto[];
}

export class AdminDisputeQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ enum: DISPUTE_STATUSES })
  @IsOptional()
  @IsIn(DISPUTE_STATUSES)
  status?: (typeof DISPUTE_STATUSES)[number];
}

export class ResolveDisputeDto extends VersionedRequestDto {
  @ApiProperty({ enum: ['customer', 'worker', 'split', 'no_action'] })
  @IsIn(['customer', 'worker', 'split', 'no_action'])
  outcome!: 'customer' | 'worker' | 'split' | 'no_action';

  @ApiProperty({ minLength: 20, maxLength: 4000 })
  @IsString()
  @MinLength(20)
  @MaxLength(4000)
  summary!: string;
}
