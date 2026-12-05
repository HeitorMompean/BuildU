import type { CategoryDto, ServiceDto, ServicePageDto } from './types.js';

const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  GBP: '£',
  EUR: '€',
  USD: '$',
};

/**
 * Indicative catalog price. Amounts are decimal strings in minor units, so the
 * formatting is done on strings and never on floats.
 */
export function formatMoney(money: { readonly amountMinor: string; readonly currency: string }): string {
  const negative = money.amountMinor.startsWith('-');
  const digits = (negative ? money.amountMinor.slice(1) : money.amountMinor).replace(/\D/g, '');
  const padded = digits.padStart(3, '0');
  const whole = padded.slice(0, -2);
  const fraction = padded.slice(-2);
  const symbol = CURRENCY_SYMBOLS[money.currency] ?? `${money.currency} `;
  return `${negative ? '-' : ''}${symbol}${whole}.${fraction}`;
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return 'Duration on request';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function categoryName(categories: readonly CategoryDto[], categoryId: string): string {
  return categories.find((category) => category.id === categoryId)?.name ?? 'Other services';
}

export function serviceSubtitle(service: ServiceDto, categories: readonly CategoryDto[]): string {
  return `${categoryName(categories, service.categoryId)} · from ${formatMoney(service.basePrice)}`;
}

export function hasMore(page: Pick<ServicePageDto, 'nextCursor'>): boolean {
  return page.nextCursor !== null;
}

/** Categories are already ordered by the API; this keeps the UI order stable. */
export function sortCategories(categories: readonly CategoryDto[]): CategoryDto[] {
  return [...categories].sort((left, right) =>
    left.sortOrder === right.sortOrder ? left.name.localeCompare(right.name) : left.sortOrder - right.sortOrder,
  );
}
