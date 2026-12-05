import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString,
  Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';

import { CursorQueryDto, PageMetaDto, VersionedRequestDto } from '../../operations/dto/api-contract.js';

export const VERIFICATION_STATUSES = ['unsubmitted', 'pending', 'verified', 'rejected', 'suspended'] as const;

export class ServiceAreaDto {
  @ApiProperty({ example: 51.5074, minimum: -90, maximum: 90 })
  @Type(() => Number) @IsNumber() @Min(-90) @Max(90) latitude!: number;

  @ApiProperty({ example: -0.1278, minimum: -180, maximum: 180 })
  @Type(() => Number) @IsNumber() @Min(-180) @Max(180) longitude!: number;

  @ApiProperty({ minimum: 1000, maximum: 50000, description: 'Service radius in metres.' })
  @Type(() => Number) @IsInt() @Min(1000) @Max(50000) radiusMeters!: number;
}

export class WorkerProfileDto {
  @ApiProperty({ format: 'uuid', description: 'Worker profile id.' }) id!: string;
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty({ type: String, nullable: true }) bio!: string | null;
  @ApiProperty({ type: [String] }) skillIds!: string[];
  @ApiProperty({ enum: VERIFICATION_STATUSES }) verificationStatus!: (typeof VERIFICATION_STATUSES)[number];
  @ApiProperty({ type: String, nullable: true }) ratingAverage!: string | null;
  @ApiProperty() ratingCount!: number;
  @ApiProperty({ type: ServiceAreaDto, nullable: true }) serviceArea!: ServiceAreaDto | null;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class WorkerProfileInputDto extends VersionedRequestDto {
  @ApiProperty({ minLength: 1, maxLength: 80 })
  @IsString() @MinLength(1) @MaxLength(80) displayName!: string;

  @ApiPropertyOptional({ maxLength: 2000, nullable: true })
  @IsOptional() @IsString() @MaxLength(2000) bio?: string | null;

  @ApiProperty({ type: [String], maxItems: 20, description: 'Catalog service ids the worker offers.' })
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) skillIds!: string[];
}

export class ServiceAreaInputDto extends VersionedRequestDto {
  @ApiProperty({ type: ServiceAreaDto })
  @ValidateNested() @Type(() => ServiceAreaDto) serviceArea!: ServiceAreaDto;
}

export class AvailabilityWindowDto {
  @ApiProperty({ minimum: 0, maximum: 6, description: '0 = Sunday.' })
  @IsInt() @Min(0) @Max(6) dayOfWeek!: number;

  @ApiProperty({ minimum: 0, maximum: 1439, description: 'Minutes after midnight.' })
  @IsInt() @Min(0) @Max(1439) startMinute!: number;

  @ApiProperty({ minimum: 1, maximum: 1440 })
  @IsInt() @Min(1) @Max(1440) endMinute!: number;
}

export class AvailabilityDto {
  @ApiProperty({ example: 'Europe/London' }) timezone!: string;
  @ApiProperty({ type: () => [AvailabilityWindowDto] }) windows!: AvailabilityWindowDto[];
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class AvailabilityInputDto extends VersionedRequestDto {
  @ApiProperty({ example: 'Europe/London' })
  @IsString() @MaxLength(64) timezone!: string;

  @ApiProperty({ type: () => [AvailabilityWindowDto], maxItems: 50 })
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => AvailabilityWindowDto)
  windows!: AvailabilityWindowDto[];
}

export class AdminWorkerDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty({ enum: VERIFICATION_STATUSES }) verificationStatus!: (typeof VERIFICATION_STATUSES)[number];
  @ApiProperty() ratingCount!: number;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class AdminWorkerPageDto extends PageMetaDto {
  @ApiProperty({ type: () => [AdminWorkerDto] }) items!: AdminWorkerDto[];
}

export class AdminWorkerQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ enum: VERIFICATION_STATUSES })
  @IsOptional() @IsIn(VERIFICATION_STATUSES) verificationStatus?: (typeof VERIFICATION_STATUSES)[number];

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(120) query?: string;
}

export class WorkerVerificationInputDto extends VersionedRequestDto {
  @ApiProperty({ enum: ['verify', 'reject', 'suspend'] })
  @IsIn(['verify', 'reject', 'suspend']) decision!: 'verify' | 'reject' | 'suspend';

  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}
