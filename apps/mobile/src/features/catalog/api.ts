import { DEFAULT_HTTP_DEPS, requestJson, type HttpDeps } from './http.js';
import type { CategoryListDto, ServiceDto, ServicePageDto, ServiceQuery } from './types.js';

export interface CatalogApi {
  listCategories(): Promise<CategoryListDto>;
  listServices(query: ServiceQuery): Promise<ServicePageDto>;
  getService(id: string): Promise<ServiceDto>;
}

export function createCatalogApi(deps: HttpDeps): CatalogApi {
  return {
    listCategories: () =>
      requestJson<CategoryListDto>(deps, '/v1/catalog/categories', { method: 'GET' }),
    listServices: (query) =>
      requestJson<ServicePageDto>(deps, '/v1/catalog/services', {
        method: 'GET',
        query: {
          cursor: query.cursor,
          limit: query.limit,
          categoryId: query.categoryId,
          query: query.query,
        },
      }),
    getService: (id) =>
      requestJson<ServiceDto>(deps, `/v1/catalog/services/${encodeURIComponent(id)}`, {
        method: 'GET',
      }),
  };
}

export const catalogApi: CatalogApi = createCatalogApi(DEFAULT_HTTP_DEPS);
