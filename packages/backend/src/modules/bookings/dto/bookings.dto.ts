import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

import { CursorQueryDto, MoneyDto, PageMetaDto, VersionedRequestDto } from '../../operations/dto/api-contract.js';

export const BOOKING_STATUSES = [
  'pending_payment', 'scheduled', 'in_progress', 'completed', 'cancelled',
] as const;

export class BookingDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty({ format: 'uuid' }) quoteId!: string;
  @ApiProperty({ format: 'uuid' }) customerId!: string;
  @ApiProperty({ format: 'uuid' }) workerId!: string;
  @ApiProperty({ enum: BOOKING_STATUSES }) status!: (typeof BOOKING_STATUSES)[number];
  @ApiProperty({ type: MoneyDto }) total!: MoneyDto;
  @ApiProperty({ format: 'date-time' }) scheduledStartAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) scheduledEndAt!: string | null;
  @ApiProperty({ format: 'date-time', nullable: true }) startedAt!: string | null;
  @ApiProperty({ format: 'date-time', nullable: true }) completedAt!: string | null;
  @ApiProperty({ format: 'date-time', nullable: true }) cancelledAt!: string | null;
  @ApiProperty({ description: 'Whether the booking may still be disputed (completed within policy window).' })
  disputeEligible!: boolean;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class BookingPageDto extends PageMetaDto {
  @ApiProperty({ type: () => [BookingDto] }) items!: BookingDto[];
}

export class BookingQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ enum: BOOKING_STATUSES })
  @IsOptional() @IsIn(BOOKING_STATUSES) status?: (typeof BOOKING_STATUSES)[number];
}

export class BookingTransitionDto extends VersionedRequestDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class CancelBookingDto extends VersionedRequestDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}
