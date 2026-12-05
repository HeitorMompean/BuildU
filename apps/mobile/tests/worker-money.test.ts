import { describe, expect, it } from 'vitest';

import { addMoney, formatMoney, multiplyMoney, parseMoneyInput } from '../src/features/quotes/index.js';

describe('parseMoneyInput', () => {
  it('parses whole and fractional amounts into minor units', () => {
    expect(parseMoneyInput('12', 'GBP')).toEqual({
      ok: true,
      value: { amountMinor: '1200', currency: 'GBP' },
    });
    expect(parseMoneyInput('12.3', 'USD')).toEqual({
      ok: true,
      value: { amountMinor: '1230', currency: 'USD' },
    });
    expect(parseMoneyInput('1,234.56', 'GBP')).toEqual({
      ok: true,
      value: { amountMinor: '123456', currency: 'GBP' },
    });
    expect(parseMoneyInput(' 0.07 ', 'GBP')).toEqual({
      ok: true,
      value: { amountMinor: '7', currency: 'GBP' },
    });
  });

  it('rejects zero, negatives, too many decimals and junk', () => {
    for (const input of ['0', '0.00', '-1', '1.234', '1e3', '', 'abc', '1.2.3']) {
      expect(parseMoneyInput(input, 'GBP').ok).toBe(false);
    }
    expect(parseMoneyInput('10', 'gbp').ok).toBe(false);
  });
});

describe('formatMoney', () => {
  it('formats exact minor units with the currency symbol', () => {
    expect(formatMoney({ amountMinor: '123456', currency: 'GBP' })).toBe('£1,234.56');
    expect(formatMoney({ amountMinor: '7', currency: 'USD' })).toBe('$0.07');
    expect(formatMoney({ amountMinor: '0', currency: 'GBP' })).toBe('£0.00');
  });

  it('keeps precision beyond the float safe integer range', () => {
    // 90,071,992,547,409.91 is well past Number.MAX_SAFE_INTEGER in cents.
    expect(formatMoney({ amountMinor: '9007199254740991', currency: 'GBP' })).toBe(
      '£90,071,992,547,409.91',
    );
  });

  it('falls back to the raw value for malformed money', () => {
    expect(formatMoney({ amountMinor: '1.5', currency: 'GBP' })).toBe('GBP 1.5');
    expect(formatMoney({ amountMinor: '100', currency: 'gbp' })).toBe('gbp 100');
  });
});

describe('arithmetic', () => {
  it('multiplies without floating point drift', () => {
    // 0.07 * 3 in binary floating point is 0.21000000000000002.
    expect(multiplyMoney({ amountMinor: '7', currency: 'GBP' }, 3).amountMinor).toBe('21');
    expect(multiplyMoney({ amountMinor: '1999', currency: 'GBP' }, 7).amountMinor).toBe('13993');
  });

  it('sums many small amounts exactly', () => {
    const total = addMoney([
      { amountMinor: '10', currency: 'GBP' },
      { amountMinor: '20', currency: 'GBP' },
      { amountMinor: '7', currency: 'GBP' },
    ]);
    expect(total).toEqual({ amountMinor: '37', currency: 'GBP' });
  });

  it('refuses to mix currencies', () => {
    expect(() =>
      addMoney([
        { amountMinor: '100', currency: 'GBP' },
        { amountMinor: '100', currency: 'USD' },
      ]),
    ).toThrow(/different currencies/);
  });
});
