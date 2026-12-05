import type { paths } from '@hs/api-client';

/** Catalog contract types derived from the generated OpenAPI `paths`. */
export type CategoryDto =
  paths['/v1/catalog/categories']['get']['responses'][200]['content']['application/json']['items'][number];

export type CategoryListDto =
  paths['/v1/catalog/categories']['get']['responses'][200]['content']['application/json'];

export type ServiceDto =
  paths['/v1/catalog/services/{id}']['get']['responses'][200]['content']['application/json'];

export type ServicePageDto =
  paths['/v1/catalog/services']['get']['responses'][200]['content']['application/json'];

export type ServiceQuery = NonNullable<
  paths['/v1/catalog/services']['get']['parameters']['query']
>;
