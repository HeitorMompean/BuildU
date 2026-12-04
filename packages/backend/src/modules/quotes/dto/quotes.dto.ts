import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsISO8601, IsInt, IsOptional,
  IsString, Matches, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';

import { CursorQueryDto, MoneyDto, PageMetaDto, VersionedRequestDto } from '../../operations/dto/api-contract.js';

export const QUOTE_STATUSES = [
  'draft', 'submitted', 'accepted', 'rejected', 'withdrawn', 'expired', 'superseded',
] as const;

export class QuoteLineItemInputDto {
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString() @MinLength(1) @MaxLength(200) description!: string;

  @ApiProperty({ minimum: 1, maximum: 1000 })
  @IsInt() @Min(1) quantity!: number;

  @ApiProperty({ example: '4500', description: 'Unit price in minor units as a non-negative decimal string.', pattern: '^\\d{1,15}$' })
  @IsString() @Matches(/^\d{1,15}$/) unitAmountMinor!: string;
}

export class QuoteLineItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() description!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty({ type: MoneyDto }) unitPrice!: MoneyDto;
  @ApiProperty({ type: MoneyDto, description: 'Server-computed quantity x unit price.' }) amount!: MoneyDto;
}

export class CreateQuoteDto {
  @ApiProperty({ type: () => [QuoteLineItemInputDto], minItems: 1, maxItems: 50 })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true })
  @Type(() => QuoteLineItemInputDto) lineItems!: QuoteLineItemInputDto[];

  @ApiProperty({ format: 'date-time', description: 'Quote expiry; must be in the future and within job policy.' })
  @IsISO8601() validUntil!: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional() @IsString() @MaxLength(2000) message?: string;
}

export class QuoteDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty({ format: 'uuid' }) workerId!: string;
  @ApiProperty({ enum: QUOTE_STATUSES }) status!: (typeof QUOTE_STATUSES)[number];
  @ApiProperty({ type: MoneyDto }) total!: MoneyDto;
  @ApiProperty({ type: () => [QuoteLineItemDto] }) lineItems!: QuoteLineItemDto[];
  @ApiProperty({ type: String, nullable: true }) message!: string | null;
  @ApiProperty({ format: 'date-time' }) validUntil!: string;
  @ApiProperty({ format: 'date-time', nullable: true }) submittedAt!: string | null;
  @ApiProperty({ format: 'date-time', nullable: true }) decidedAt!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class QuotePageDto extends PageMetaDto {
  @ApiProperty({ type: () => [QuoteDto] }) items!: QuoteDto[];
}

export class QuoteQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ enum: QUOTE_STATUSES })
  @IsOptional() @IsIn(QUOTE_STATUSES) status?: (typeof QUOTE_STATUSES)[number];
}

export class AcceptQuoteDto extends VersionedRequestDto {}

export class RejectQuoteDto extends VersionedRequestDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

export class WithdrawQuoteDto extends VersionedRequestDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class QuoteAcceptedDto {
  @ApiProperty({ format: 'uuid' }) quoteId!: string;
  @ApiProperty({ enum: ['accepted'] }) status!: 'accepted';
  @ApiProperty({ format: 'uuid', description: 'Booking created by acceptance.' }) bookingId!: string;
  @ApiProperty({ type: MoneyDto }) total!: MoneyDto;
}

export class AdminQuoteDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty({ format: 'uuid' }) workerId!: string;
  @ApiProperty({ enum: QUOTE_STATUSES }) status!: (typeof QUOTE_STATUSES)[number];
  @ApiProperty({ type: MoneyDto }) total!: MoneyDto;
  @ApiProperty({ format: 'date-time' }) submittedAt!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class AdminQuotePageDto extends PageMetaDto {
  @ApiProperty({ type: () => [AdminQuoteDto] }) items!: AdminQuoteDto[];
}

export class AdminQuoteQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ enum: QUOTE_STATUSES })
  @IsOptional() @IsIn(QUOTE_STATUSES) status?: (typeof QUOTE_STATUSES)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional() @IsString() jobId?: string;
}
