export const FEATURE = 'catalog';

export { catalogApi, createCatalogApi, type CatalogApi } from './api.js';
export { DEFAULT_HTTP_DEPS, ApiRequestError, requestJson, type HttpDeps } from './http.js';
export {
  categoryName,
  formatDuration,
  formatMoney,
  hasMore,
  serviceSubtitle,
  sortCategories,
} from './catalog-view.js';
export {
  normalizeQuestions,
  questionsForService,
  toRequirementMap,
  validateAnswers,
  type QuestionErrors,
  type QuestionKind,
  type RequirementAnswers,
  type RequirementQuestion,
  type RequirementSchemaSource,
} from './questions.js';
export type {
  CategoryDto,
  CategoryListDto,
  ServiceDto,
  ServicePageDto,
  ServiceQuery,
} from './types.js';
