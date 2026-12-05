import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { PublicEndpoint, contractSeam } from '../operations/dto/api-contract.js';
import { CategoryListDto, ServiceDto, ServicePageDto, ServiceQueryDto } from './dto/catalog.dto.js';

/** Public catalog contracts. Prices are indicative; quotes are commitments. */
@ApiTags('catalog')
@Controller('v1')
export class CatalogController {
  @Get('catalog/categories')
  @PublicEndpoint()
  @ApiOperation({ operationId: 'listCatalogCategories', summary: 'List active service categories' })
  @ApiOkResponse({ type: CategoryListDto })
  listCategories(): CategoryListDto { contractSeam('GET /v1/catalog/categories'); }

  @Get('catalog/services')
  @PublicEndpoint()
  @ApiOperation({ operationId: 'listCatalogServices', summary: 'List services, optionally filtered by category or name' })
  @ApiOkResponse({ type: ServicePageDto })
  listServices(@Query() query: ServiceQueryDto): ServicePageDto { void query; contractSeam('GET /v1/catalog/services'); }

  @Get('catalog/services/:id')
  @PublicEndpoint()
  @ApiOperation({ operationId: 'getCatalogService', summary: 'Get one service and its requirement schema version' })
  @ApiOkResponse({ type: ServiceDto })
  getService(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): ServiceDto {
    void id; contractSeam('GET /v1/catalog/services/{id}');
  }
}
