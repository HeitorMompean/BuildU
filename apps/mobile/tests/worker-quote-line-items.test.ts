import { describe, expect, it } from 'vitest';

import {
  MAX_LINE_ITEMS,
  buildQuoteBody,
  priceLineItems,
  totalLabel,
  validityOptions,
} from '../src/features/quotes/index.js';

const NOW = Date.parse('2026-05-01T12:00:00.000Z');

describe('priceLineItems', () => {
  it('totals quantity x unit price exactly in minor units', () => {
    const result = priceLineItems(
      [
        { description: 'Gate posts', quantity: '3', unitPrice: '19.99' },
        { description: 'Fitting', quantity: '1', unitPrice: '45.00' },
      ],
      'GBP',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.lines[0]?.amount.amountMinor).toBe('5997');
    expect(result.lines[1]?.amount.amountMinor).toBe('4500');
    expect(result.total).toEqual({ amountMinor: '10497', currency: 'GBP' });
    expect(totalLabel(result.lines)).toBe('£104.97');
  });

  it('rejects an empty quote', () => {
    const result = priceLineItems([], 'GBP');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors['lineItems']).toMatch(/at least one/i);
  });

  it('rejects invalid quantity, price and description with field errors', () => {
    const result = priceLineItems(
      [
        { description: '   ', quantity: '1', unitPrice: '10' },
        { description: 'Valid', quantity: '0', unitPrice: '10' },
        { description: 'Valid', quantity: '1', unitPrice: '10.999' },
        { description: 'x'.repeat(201), quantity: '1', unitPrice: '10' },
      ],
      'GBP',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors['lineItems.0.description']).toBeDefined();
    expect(result.errors['lineItems.1.quantity']).toBeDefined();
    expect(result.errors['lineItems.2.unitPrice']).toBeDefined();
    expect(result.errors['lineItems.3.description']).toBeDefined();
  });

  it('caps the number of lines', () => {
    const rows = Array.from({ length: MAX_LINE_ITEMS + 1 }, (_, index) => ({
      description: `Line ${index}`,
      quantity: '1',
      unitPrice: '1',
    }));
    expect(priceLineItems(rows, 'GBP').ok).toBe(false);
  });
});

describe('buildQuoteBody', () => {
  it('sends unitAmountMinor, not a float or a nested money object', () => {
    const priced = priceLineItems(
      [{ description: 'Timber', quantity: '2', unitPrice: '12.34' }],
      'GBP',
    );
    if (!priced.ok) throw new Error('expected priced lines');
    const body = buildQuoteBody(priced.lines, '2026-05-08T12:00:00.000Z', '  Includes vat  ');
    expect(body.lineItems).toEqual([
      { description: 'Timber', quantity: 2, unitAmountMinor: '1234' },
    ]);
    expect(body.validUntil).toBe('2026-05-08T12:00:00.000Z');
    expect(body.message).toBe('Includes vat');
    expect(JSON.stringify(body)).not.toContain('float');
  });

  it('omits an empty message', () => {
    const priced = priceLineItems(
      [{ description: 'Timber', quantity: '1', unitPrice: '1.00' }],
      'GBP',
    );
    if (!priced.ok) throw new Error('expected priced lines');
    const body = buildQuoteBody(priced.lines, '2026-05-08T12:00:00.000Z', '   ');
    expect(body.message).toBeUndefined();
  });
});

describe('validityOptions', () => {
  it('offers only future expiry instants', () => {
    const options = validityOptions(NOW);
    expect(options.map((option) => option.label)).toEqual(['24 hours', '3 days', '7 days']);
    for (const option of options) {
      expect(Date.parse(option.validUntil)).toBeGreaterThan(NOW);
    }
  });
});
