import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

import { CursorQueryDto, MoneyDto, PageMetaDto, VersionedRequestDto } from '../../operations/dto/api-contract.js';
import { GeoPointDto, JobScheduleDto } from '../../jobs/dto/jobs.dto.js';

export const OPPORTUNITY_STATUSES = ['open', 'accepted', 'declined', 'expired', 'withdrawn'] as const;

export class OpportunityJobDto {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty({ format: 'uuid' }) serviceId!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ type: JobScheduleDto }) schedule!: JobScheduleDto;
  @ApiProperty({ type: GeoPointDto, description: 'Approximate area; the exact address is never sent pre-booking.' })
  approximateArea!: GeoPointDto;
  @ApiProperty({ description: 'Distance from the worker service area, in metres.' }) distanceMeters!: number;
  @ApiProperty({ type: MoneyDto, nullable: true }) budget!: MoneyDto | null;
}

/** A ranked job invitation for one worker. */
export class OpportunityDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: OPPORTUNITY_STATUSES }) status!: (typeof OPPORTUNITY_STATUSES)[number];
  @ApiProperty({ type: OpportunityJobDto }) job!: OpportunityJobDto;
  @ApiProperty({ type: String, description: 'Opaque ranking score; ordering is stable for equal scores.' }) rankScore!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class OpportunityPageDto extends PageMetaDto {
  @ApiProperty({ type: () => [OpportunityDto] }) items!: OpportunityDto[];
}

export class OpportunityQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ enum: OPPORTUNITY_STATUSES, default: 'open' })
  @IsOptional() @IsIn(OPPORTUNITY_STATUSES) status?: (typeof OPPORTUNITY_STATUSES)[number];
}

export class DeclineOpportunityDto extends VersionedRequestDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class AcceptOpportunityDto extends VersionedRequestDto {}

export class OpportunityAcceptedDto {
  @ApiProperty({ format: 'uuid' }) opportunityId!: string;
  @ApiProperty({ enum: ['accepted'] }) status!: 'accepted';
  @ApiProperty({ format: 'date-time' }) acceptedAt!: string;
  @ApiProperty({ format: 'date-time' }) quoteDeadlineAt!: string;
}

export class OpportunityDeclinedDto {
  @ApiProperty({ format: 'uuid' }) opportunityId!: string;
  @ApiProperty({ enum: ['declined'] }) status!: 'declined';
}
