import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

import { CursorQueryDto, MoneyDto, PageMetaDto } from '../../operations/dto/api-contract.js';

export class CategoryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'plumbing' }) slug!: string;
  @ApiProperty({ example: 'Plumbing' }) name!: string;
  @ApiProperty({ description: 'Ascending display order.' }) sortOrder!: number;
  @ApiProperty() active!: boolean;
}

export class CategoryListDto {
  @ApiProperty({ type: () => [CategoryDto] }) items!: CategoryDto[];
}

export class ServiceDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) categoryId!: string;
  @ApiProperty({ example: 'emergency-leak-repair' }) slug!: string;
  @ApiProperty({ example: 'Emergency leak repair' }) name!: string;
  @ApiProperty() description!: string;
  @ApiProperty({ type: MoneyDto, description: 'Indicative price floor; the quote remains the commitment.' }) basePrice!: MoneyDto;
  @ApiProperty() durationMinutes!: number;
  @ApiProperty() requirementSchemaVersion!: string;
  @ApiProperty() active!: boolean;
}

export class ServiceQueryDto extends CursorQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional() @IsString() categoryId?: string;

  @ApiPropertyOptional({ description: 'Case-insensitive name search.' })
  @IsOptional() @IsString() @MaxLength(120) query?: string;
}

export class ServicePageDto extends PageMetaDto {
  @ApiProperty({ type: () => [ServiceDto] }) items!: ServiceDto[];
}
