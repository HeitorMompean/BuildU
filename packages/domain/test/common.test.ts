import { describe, expect, it } from 'vitest';
import {
  MAX_INT64,
  MIN_INT64,
  addMoney,
  compareMoney,
  isCurrency,
  money,
  moneyEquals,
  negateMoney,
  parseUuid,
  subtractMoney,
  sumMoney,
  zeroMoney,
} from '../src/index.js';
import {
  addMinutes,
  compareInstants,
  fixedClock,
  isExpired,
  isValidWindow,
  parseInstant,
  systemClock,
  unsafeInstant,
} from '../src/common/time.js';

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

function mustMoney(amount: string, currency = 'USD') {
  const result = money(amount, currency);
  if (!result.ok) throw new Error(`fixture money failed: ${result.error.code}`);
  return result.value;
}

function mustInstant(value: string) {
  const result = parseInstant(value);
  if (!result.ok) throw new Error(`fixture instant failed: ${result.error.code}`);
  return result.value;
}

describe('ids', () => {
  it('accepts RFC 4122 v4 UUIDs and rejects arbitrary hex', () => {
    expect(parseUuid(ID).ok).toBe(true);
    expect(parseUuid('3f2504e0-4f89-01d3-9a0c-0305e82c3301').ok).toBe(false);
    expect(parseUuid('not-a-uuid').ok).toBe(false);
    expect(parseUuid(42).ok).toBe(false);
  });

  it('returns a stable error code', () => {
    const result = parseUuid('nope');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_ID');
  });
});

describe('money', () => {
  it('normalises integer minor units and keeps the currency', () => {
    const value = mustMoney('0');
    expect(value).toEqual({ amountMinor: '0', currency: 'USD' });
    expect(isCurrency('EUR')).toBe(true);
    expect(isCurrency('usd')).toBe(false);
  });

  it('rejects floats, exponents, whitespace, and leading zeros', () => {
    expect(money('10.5', 'USD').ok).toBe(false);
    expect(money('1e3', 'USD').ok).toBe(false);
    expect(money(' 10', 'USD').ok).toBe(false);
    expect(money('007', 'USD').ok).toBe(false);
    expect(money('-0', 'USD').ok).toBe(false);
    expect(money(Number.NaN, 'USD').ok).toBe(false);
    expect(money(10.5, 'USD').ok).toBe(false);
    expect(money('10', 'US').ok).toBe(false);
  });

  it('rejects values outside the signed 64-bit range', () => {
    const tooBig = (MAX_INT64 + 1n).toString();
    const tooSmall = (MIN_INT64 - 1n).toString();
    expect(money(tooBig, 'USD').ok).toBe(false);
    expect(money(tooSmall, 'USD').ok).toBe(false);
    const max = money(MAX_INT64.toString(), 'USD');
    const min = money(MIN_INT64.toString(), 'USD');
    expect(max.ok).toBe(true);
    expect(min.ok).toBe(true);
  });

  it('adds and subtracts exactly, including negatives', () => {
    const five = mustMoney('500');
    const three = mustMoney('300');
    expect(addMoney(five, three)).toEqual({ ok: true, value: { amountMinor: '800', currency: 'USD' } });
    expect(subtractMoney(three, five)).toEqual({
      ok: true,
      value: { amountMinor: '-200', currency: 'USD' },
    });
    expect(negateMoney(three)).toEqual({ ok: true, value: { amountMinor: '-300', currency: 'USD' } });
    expect(compareMoney(five, three)).toEqual({ ok: true, value: 1 });
    expect(moneyEquals(five, mustMoney('500'))).toBe(true);
    expect(zeroMoney('USD')).toEqual({ ok: true, value: { amountMinor: '0', currency: 'USD' } });
  });

  it('rejects overflow on arithmetic and sums', () => {
    const max = mustMoney(MAX_INT64.toString());
    const one = mustMoney('1');
    const overflow = addMoney(max, one);
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) expect(overflow.error.code).toBe('MONEY_OVERFLOW');

    const sum = sumMoney('USD', [max, one]);
    expect(sum.ok).toBe(false);
    if (!sum.ok) expect(sum.error.code).toBe('MONEY_OVERFLOW');
  });

  it('rejects mixed currencies', () => {
    const usd = mustMoney('100');
    const eur = mustMoney('100', 'EUR');
    const added = addMoney(usd, eur);
    expect(added.ok).toBe(false);
    if (!added.ok) expect(added.error.code).toBe('CURRENCY_MISMATCH');
    expect(compareMoney(usd, eur).ok).toBe(false);
    expect(sumMoney('USD', [usd, eur]).ok).toBe(false);
  });
});

describe('time', () => {
  it('parses UTC instants and normalises to millisecond precision', () => {
    expect(mustInstant('2026-01-01T10:00:00Z')).toBe('2026-01-01T10:00:00.000Z');
    expect(parseInstant('2026-01-01T10:00:00+01:00').ok).toBe(false);
    expect(parseInstant('2026-13-01T10:00:00Z').ok).toBe(false);
    expect(parseInstant('2026-01-01').ok).toBe(false);
  });

  it('compares, expires inclusively at the boundary, and adds minutes', () => {
    const start = mustInstant('2026-01-01T10:00:00Z');
    const end = mustInstant('2026-01-01T11:00:00Z');
    expect(compareInstants(start, end)).toBe(-1);
    expect(isExpired(start, end)).toBe(false);
    expect(isExpired(end, end)).toBe(true);
    expect(isValidWindow(start, end)).toBe(true);
    expect(isValidWindow(end, start)).toBe(false);

    const later = addMinutes(start, 30);
    expect(later.ok).toBe(true);
    if (later.ok) expect(later.value).toBe('2026-01-01T10:30:00.000Z');

    expect(fixedClock(start).now()).toBe(start);
    expect(parseInstant(systemClock().now()).ok).toBe(true);
    expect(unsafeInstant(start)).toBe(start);
  });
});
