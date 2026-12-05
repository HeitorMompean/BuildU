import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn, IsISO8601, IsNumber, IsObject, IsOptional, IsString,
  Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';

import { CursorQueryDto, MoneyDto, PageMetaDto, VersionedRequestDto } from '../../operations/dto/api-contract.js';

export const JOB_STATES = [
  'draft', 'open', 'matching', 'awaiting_quote_selection', 'booked', 'closed', 'cancelled', 'expired',
] as const;
export type JobState = (typeof JOB_STATES)[number];

export class GeoPointDto {
  @ApiProperty({ minimum: -90, maximum: 90 })
  @Type(() => Number) @IsNumber() @Min(-90) @Max(90) latitude!: number;

  @ApiProperty({ minimum: -180, maximum: 180 })
  @Type(() => Number) @IsNumber() @Min(-180) @Max(180) longitude!: number;
}

/** Exact address/coordinates are withheld from anyone but owner, booked worker, admin. */
export class JobLocationDto {
  @ApiProperty({ type: Number, nullable: true, description: 'Withheld when not authorised.' }) latitude!: number | null;
  @ApiProperty({ type: Number, nullable: true }) longitude!: number | null;
  @ApiProperty({ type: String, nullable: true }) addressLine1!: string | null;
  @ApiProperty({ type: String, nullable: true }) addressLine2!: string | null;
  @ApiProperty({ type: String, nullable: true }) city!: string | null;
  @ApiProperty({ type: String, nullable: true }) postcode!: string | null;
  @ApiProperty({ description: 'False when only an approximate area is exposed.' }) exact!: boolean;
  @ApiProperty({ description: 'Approximation radius in metres when not exact.' }) radiusMeters!: number;
}

export class JobScheduleDto {
  @ApiProperty({ format: 'date-time' })
  @IsISO8601() startAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  @IsOptional() @IsISO8601() endAt!: string | null;

  @ApiProperty({ enum: ['fixed', 'flexible'] })
  @IsIn(['fixed', 'flexible']) flexibility!: 'fixed' | 'flexible';
}

export class JobLocationInputDto {
  @ApiProperty({ minimum: -90, maximum: 90 })
  @Type(() => Number) @IsNumber() @Min(-90) @Max(90) latitude!: number;

  @ApiProperty({ minimum: -180, maximum: 180 })
  @Type(() => Number) @IsNumber() @Min(-180) @Max(180) longitude!: number;

  @ApiProperty({ maxLength: 200 })
  @IsString() @MinLength(1) @MaxLength(200) addressLine1!: string;

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional() @IsString() @MaxLength(200) addressLine2?: string;

  @ApiProperty({ maxLength: 120 })
  @IsString() @MinLength(1) @MaxLength(120) city!: string;

  @ApiProperty({ maxLength: 16 })
  @IsString() @MinLength(3) @MaxLength(16) postcode!: string;
}

export class CreateJobDto {
  @ApiProperty({ format: 'uuid', description: 'Catalog service id.' })
  @IsString() serviceId!: string;

  @ApiProperty({ minLength: 5, maxLength: 120 })
  @IsString() @MinLength(5) @MaxLength(120) title!: string;

  @ApiProperty({ minLength: 20, maxLength: 4000 })
  @IsString() @MinLength(20) @MaxLength(4000) description!: string;

  @ApiProperty({ type: JobScheduleDto })
  @ValidateNested() @Type(() => JobScheduleDto) schedule!: JobScheduleDto;

  @ApiProperty({ type: JobLocationInputDto })
  @ValidateNested() @Type(() => JobLocationInputDto) location!: JobLocationInputDto;

  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } })
  @IsOptional() @IsObject() requirements?: Record<string, string>;

  @ApiPropertyOptional({ type: MoneyDto, description: 'Optional customer budget; never treated as the price.' })
  @IsOptional() @ValidateNested() @Type(() => MoneyDto) budget?: MoneyDto;
}

export class JobSummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) customerId!: string;
  @ApiProperty({ format: 'uuid' }) serviceId!: string;
  @ApiProperty({ enum: JOB_STATES }) status!: JobState;
  @ApiProperty() title!: string;
  @ApiProperty({ type: JobScheduleDto }) schedule!: JobScheduleDto;
  @ApiProperty({ type: JobLocationDto }) location!: JobLocationDto;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class JobDto extends JobSummaryDto {
  @ApiProperty() description!: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } }) requirements!: Record<string, string>;
  @ApiProperty({ type: MoneyDto, nullable: true }) budget!: MoneyDto | null;
  @ApiProperty({ description: 'Number of submitted quotes visible to the owner.' }) quoteCount!: number;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) acceptedQuoteId!: string | null;
}

export class JobPageDto extends PageMetaDto {
  @ApiProperty({ type: () => [JobSummaryDto] }) items!: JobSummaryDto[];
}

export class JobQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ enum: JOB_STATES })
  @IsOptional() @IsIn(JOB_STATES) status?: JobState;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional() @IsString() serviceId?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional() @IsISO8601() scheduledAfter?: string;
}

export class UpdateJobDto extends VersionedRequestDto {
  @ApiPropertyOptional({ minLength: 5, maxLength: 120 })
  @IsOptional() @IsString() @MinLength(5) @MaxLength(120) title?: string;

  @ApiPropertyOptional({ minLength: 20, maxLength: 4000 })
  @IsOptional() @IsString() @MinLength(20) @MaxLength(4000) description?: string;

  @ApiPropertyOptional({ type: JobScheduleDto })
  @IsOptional() @ValidateNested() @Type(() => JobScheduleDto) schedule?: JobScheduleDto;

  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } })
  @IsOptional() @IsObject() requirements?: Record<string, string>;
}

export class CancelJobDto extends VersionedRequestDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

export class AdminJobDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) customerId!: string;
  @ApiProperty({ enum: JOB_STATES }) status!: JobState;
  @ApiProperty() title!: string;
  @ApiProperty({ type: JobScheduleDto }) schedule!: JobScheduleDto;
  @ApiProperty({ description: 'Approximate area only; no address.' }) area!: GeoPointDto;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class AdminJobPageDto extends PageMetaDto {
  @ApiProperty({ type: () => [AdminJobDto] }) items!: AdminJobDto[];
}

export class AdminJobQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ enum: JOB_STATES })
  @IsOptional() @IsIn(JOB_STATES) status?: JobState;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional() @IsString() customerId?: string;

  @ApiPropertyOptional({ description: 'Matches title or public reference.' })
  @IsOptional() @IsString() @MaxLength(120) query?: string;
}
