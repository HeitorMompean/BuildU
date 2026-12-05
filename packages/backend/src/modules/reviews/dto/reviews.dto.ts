import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength,
} from 'class-validator';

import { CursorQueryDto, PageMetaDto, VersionedRequestDto } from '../../operations/dto/api-contract.js';

export class CreateReviewDto {
  @ApiProperty({ minimum: 1, maximum: 5 })
  @Type(() => Number) @IsInt() @Min(1) @Max(5) rating!: number;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;

  @ApiPropertyOptional({ type: [String], maxItems: 5 })
  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsString({ each: true }) tags?: string[];
}

/** Public review projection: the reviewer is shown by display name only. */
export class ReviewDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) workerId!: string;
  @ApiProperty() rating!: number;
  @ApiProperty({ type: String, nullable: true }) comment!: string | null;
  @ApiProperty({ type: String, nullable: true }) reviewerDisplayName!: string | null;
  @ApiProperty({ type: [String] }) tags!: string[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class ReviewPageDto extends PageMetaDto {
  @ApiProperty({ type: () => [ReviewDto] }) items!: ReviewDto[];
}

export class ReviewQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 5 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5) rating?: number;
}

export class AdminReviewDto extends ReviewDto {
  @ApiProperty({ format: 'uuid' }) bookingId!: string;
  @ApiProperty({ format: 'uuid' }) reviewerId!: string;
  @ApiProperty({ enum: ['visible', 'hidden'] }) visibility!: 'visible' | 'hidden';
  @ApiProperty({ minimum: 1 }) version!: number;
}

export class AdminReviewPageDto extends PageMetaDto {
  @ApiProperty({ type: () => [AdminReviewDto] }) items!: AdminReviewDto[];
}

export class ReviewModerationDto extends VersionedRequestDto {
  @ApiProperty({ enum: ['hide', 'restore'] })
  @IsIn(['hide', 'restore']) decision!: 'hide' | 'restore';

  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}
