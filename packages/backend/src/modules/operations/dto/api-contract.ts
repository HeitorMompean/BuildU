// Shared non-payment HTTP contract primitives for Round 4 (R04-G, CONTRACTS).
import {
  applyDecorators,
  NotImplementedException,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExtension,
  ApiHeader,
  ApiProperty,
  ApiPropertyOptional,
  ApiResponse,
  ApiSecurity,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../../common/guards/permissions.guard.js';

/** Metadata keys consumed by R03-C's guards once they are wired. */
export const AUTH_METADATA = 'hs:auth';
export const PERMISSIONS_METADATA = 'hs:permissions';
export const OWNERSHIP_METADATA = 'hs:ownership';
export const IDEMPOTENT_METADATA = 'hs:idempotent';

export type AuthKind = 'public' | 'bearer';
export type Ownership = 'public' | 'customer' | 'worker' | 'participant' | 'admin';

/** Stable error envelope returned by every non-2xx response. */
export class ApiErrorDto {
  @ApiProperty({ example: 'JOB_NOT_EDITABLE' })
  @IsString()
  @MaxLength(64)
  code!: string;

  @ApiProperty({ example: 'The job can no longer be edited.' })
  @IsString()
  @MaxLength(500)
  message!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: 'Safe, non-sensitive metadata about the failure.',
  })
  @IsOptional()
  details?: Record<string, string>;

  @ApiPropertyOptional({ description: 'Correlation id echoed from the request.' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  requestId?: string;
}

/** Cursor pagination query shared by every list route. */
export class CursorQueryDto {
  @ApiPropertyOptional({
    description: 'Opaque forward cursor from a previous page. Omit for the first page.',
    maxLength: 512,
  })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

/** Added to every paginated response. */
export class PageMetaDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Cursor for the next page, or null at the end.',
  })
  @IsOptional()
  @IsString()
  nextCursor!: string | null;
}

/** Money is a signed 64-bit minor-unit amount as a decimal string plus ISO-4217. */
export class MoneyDto {
  @ApiProperty({
    example: '2500',
    description: 'Amount in minor units (pence/cents) as a decimal string.',
    pattern: '^-?\\d{1,15}$',
  })
  @IsString()
  @Matches(/^-?\d{1,15}$/)
  amountMinor!: string;

  @ApiProperty({ example: 'GBP', pattern: '^[A-Z]{3}$' })
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency!: string;
}

/** Optimistic concurrency token accepted by PATCH/transition routes. */
export class VersionedRequestDto {
  @ApiProperty({ minimum: 1, description: 'Version the client last observed. Mismatch is rejected with 409.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

/** Marks a route authenticated and records authorization metadata for R03-C guards. */
export function AuthenticatedEndpoint(
  ownership: Ownership,
  permissions: readonly string[] = [],
): MethodDecorator & ClassDecorator {
  const decorators: Array<MethodDecorator & ClassDecorator> = [
    UseGuards(JwtAuthGuard, PermissionsGuard),
    SetMetadata(AUTH_METADATA, 'bearer' satisfies AuthKind),
    SetMetadata(PERMISSIONS_METADATA, permissions),
    SetMetadata(OWNERSHIP_METADATA, ownership),
    ApiBearerAuth(),
    ApiExtension('x-auth', 'bearer'),
    ApiExtension('x-ownership', ownership),
    ApiResponse({ status: 401, type: ApiErrorDto, description: 'Missing, expired, or invalid access token.' }),
    ApiResponse({ status: 403, type: ApiErrorDto, description: 'Authenticated but not permitted for this resource.' }),
  ];
  if (permissions.length > 0) decorators.push(ApiExtension('x-permissions', [...permissions]));
  return applyDecorators(...decorators);
}

/** Marks a route publicly readable; no bearer token is required. */
export function PublicEndpoint(ownership: Ownership = 'public'): MethodDecorator & ClassDecorator {
  return applyDecorators(
    SetMetadata(AUTH_METADATA, 'public' satisfies AuthKind),
    SetMetadata(PERMISSIONS_METADATA, [] as const),
    SetMetadata(OWNERSHIP_METADATA, ownership),
    ApiSecurity({}),
    ApiExtension('x-auth', 'public'),
    ApiExtension('x-ownership', ownership),
  );
}

/** Documents the mandatory Idempotency-Key header on side-effecting routes. */
export function Idempotent(): MethodDecorator {
  return applyDecorators(
    SetMetadata(IDEMPOTENT_METADATA, true),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      description: 'Client-generated key (16-128 chars) making this request safe to retry.',
      schema: { type: 'string', minLength: 16, maxLength: 128 },
    }),
    ApiResponse({
      status: 409,
      type: ApiErrorDto,
      description: 'The idempotency key was reused with a different request, or the resource changed concurrently.',
    }),
  );
}

/** Documented seam: Round 4 defines the contract only; services land later. */
export function contractSeam(operation: string): never {
  throw new NotImplementedException({
    code: 'NOT_IMPLEMENTED',
    message: `${operation} is defined by the Round 4 contract; its service lands in a later round.`,
  });
}
