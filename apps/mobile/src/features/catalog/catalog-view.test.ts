import { describe, expect, it } from 'vitest';
import {
  categoryName,
  formatDuration,
  formatMoney,
  hasMore,
  serviceSubtitle,
  sortCategories,
} from './catalog-view.js';
import type { CategoryDto, ServiceDto } from './types.js';

const categories: CategoryDto[] = [
  { id: 'c2', slug: 'garden', name: 'Garden', sortOrder: 2, active: true },
  { id: 'c1', slug: 'plumbing', name: 'Plumbing', sortOrder: 1, active: true },
];

const service: ServiceDto = {
  id: 's1',
  categoryId: 'c1',
  slug: 'leak-repair',
  name: 'Emergency leak repair',
  description: 'Fast response for leaks.',
  basePrice: { amountMinor: '2500', currency: 'GBP' },
  durationMinutes: 90,
  requirementSchemaVersion: '2026-01',
  active: true,
};

describe('formatMoney', () => {
  it('formats minor units without floating point', () => {
    expect(formatMoney({ amountMinor: '2500', currency: 'GBP' })).toBe('£25.00');
    expect(formatMoney({ amountMinor: '5', currency: 'GBP' })).toBe('£0.05');
    expect(formatMoney({ amountMinor: '123456', currency: 'EUR' })).toBe('€1234.56');
    expect(formatMoney({ amountMinor: '100', currency: 'JPY' })).toBe('JPY 1.00');
  });

  it('keeps a negative sign', () => {
    expect(formatMoney({ amountMinor: '-250', currency: 'USD' })).toBe('-$2.50');
  });
});

describe('formatDuration', () => {
  it('renders minutes and hours', () => {
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(90)).toBe('1 h 30 min');
    expect(formatDuration(120)).toBe('2 h');
    expect(formatDuration(0)).toBe('Duration on request');
  });
});

describe('catalog labels', () => {
  it('names the category or falls back', () => {
    expect(categoryName(categories, 'c1')).toBe('Plumbing');
    expect(categoryName(categories, 'missing')).toBe('Other services');
  });

  it('summarises a service with its category and floor price', () => {
    expect(serviceSubtitle(service, categories)).toBe('Plumbing · from £25.00');
  });

  it('orders categories by sortOrder', () => {
    expect(sortCategories(categories).map((category) => category.id)).toEqual(['c1', 'c2']);
  });

  it('detects another page', () => {
    expect(hasMore({ nextCursor: 'abc' })).toBe(true);
    expect(hasMore({ nextCursor: null })).toBe(false);
  });
});
