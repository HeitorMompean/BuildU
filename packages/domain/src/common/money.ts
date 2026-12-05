import { fail, type Result, ok } from './result.js';

/**
 * Exact money: signed 64-bit integer minor units plus an ISO 4217 currency.
 *
 * No floating point is ever accepted or produced. `amountMinor` is a canonical
 * decimal integer string (`0`, `1234`, `-50`) so values survive JSON transport
 * without precision loss.
 */
export interface Money {
  readonly amountMinor: string;
  readonly currency: string;
}

/** Signed 64-bit range from the data specification. */
export const MIN_INT64 = -9223372036854775808n;
export const MAX_INT64 = 9223372036854775807n;

const INTEGER_PATTERN = /^-?(0|[1-9][0-9]*)$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export type MoneyInput = string | bigint | number;

function toBigInt(value: MoneyInput): bigint | undefined {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) ? BigInt(value) : undefined;
  }
  if (!INTEGER_PATTERN.test(value)) return undefined;
  if (value === '-0') return undefined;
  return BigInt(value);
}

function inRange(value: bigint): boolean {
  return value >= MIN_INT64 && value <= MAX_INT64;
}

export function isCurrency(value: unknown): boolean {
  return typeof value === 'string' && CURRENCY_PATTERN.test(value);
}

/** Builds validated money or returns a domain error. */
export function money(amountMinor: MoneyInput, currency: string): Result<Money> {
  const amount = toBigInt(amountMinor);
  if (amount === undefined) {
    return fail('INVALID_MONEY', 'amount must be an integer number of minor units', {
      amount: String(amountMinor).slice(0, 32),
    });
  }
  if (!inRange(amount)) {
    return fail('MONEY_OVERFLOW', 'amount is outside the signed 64-bit minor-unit range');
  }
  if (!isCurrency(currency)) {
    return fail('INVALID_CURRENCY', 'currency must be an uppercase ISO 4217 code', {
      currency: currency.slice(0, 8),
    });
  }
  return ok({ amountMinor: amount.toString(), currency });
}

export function zeroMoney(currency: string): Result<Money> {
  return money('0', currency);
}

export function moneyToBigInt(value: Money): bigint {
  return BigInt(value.amountMinor);
}

export function moneyEquals(left: Money, right: Money): boolean {
  return left.currency === right.currency && left.amountMinor === right.amountMinor;
}

export function isZeroMoney(value: Money): boolean {
  return value.amountMinor === '0';
}

export function isNegativeMoney(value: Money): boolean {
  return moneyToBigInt(value) < 0n;
}

function sameCurrency(left: Money, right: Money): boolean {
  return left.currency === right.currency;
}

function fromBigInt(amount: bigint, currency: string): Result<Money> {
  if (!inRange(amount)) {
    return fail('MONEY_OVERFLOW', 'arithmetic result is outside the signed 64-bit range');
  }
  return ok({ amountMinor: amount.toString(), currency });
}

export function addMoney(left: Money, right: Money): Result<Money> {
  if (!sameCurrency(left, right)) {
    return fail('CURRENCY_MISMATCH', 'cannot add money in different currencies', {
      left: left.currency,
      right: right.currency,
    });
  }
  return fromBigInt(moneyToBigInt(left) + moneyToBigInt(right), left.currency);
}

export function subtractMoney(left: Money, right: Money): Result<Money> {
  if (!sameCurrency(left, right)) {
    return fail('CURRENCY_MISMATCH', 'cannot subtract money in different currencies', {
      left: left.currency,
      right: right.currency,
    });
  }
  return fromBigInt(moneyToBigInt(left) - moneyToBigInt(right), left.currency);
}

export function negateMoney(value: Money): Result<Money> {
  return fromBigInt(-moneyToBigInt(value), value.currency);
}

export function absMoney(value: Money): Result<Money> {
  const amount = moneyToBigInt(value);
  return fromBigInt(amount < 0n ? -amount : amount, value.currency);
}

/** Returns -1, 0, or 1; different currencies are an error, not an ordering. */
export function compareMoney(left: Money, right: Money): Result<-1 | 0 | 1> {
  if (!sameCurrency(left, right)) {
    return fail('CURRENCY_MISMATCH', 'cannot compare money in different currencies', {
      left: left.currency,
      right: right.currency,
    });
  }
  const a = moneyToBigInt(left);
  const b = moneyToBigInt(right);
  if (a < b) return ok(-1);
  if (a > b) return ok(1);
  return ok(0);
}

/** Sums amounts that must all share one currency; overflow is rejected. */
export function sumMoney(currency: string, amounts: readonly Money[]): Result<Money> {
  let total = 0n;
  for (const amount of amounts) {
    if (amount.currency !== currency) {
      return fail('CURRENCY_MISMATCH', 'cannot sum money in different currencies', {
        expected: currency,
        actual: amount.currency,
      });
    }
    total += moneyToBigInt(amount);
    if (!inRange(total)) {
      return fail('MONEY_OVERFLOW', 'sum is outside the signed 64-bit range');
    }
  }
  return ok({ amountMinor: total.toString(), currency });
}

/** Formats a diagnostic string only; never use money as a number in rules. */
export function formatMoney(value: Money): string {
  return `${value.amountMinor} ${value.currency}`;
}
