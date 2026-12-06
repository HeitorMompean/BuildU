/**
 * Exact money for worker quotes.
 *
 * Values travel as signed 64-bit minor units in a decimal string. Nothing here
 * converts an amount to a binary float: parsing builds a BigInt, totals use
 * BigInt arithmetic, and formatting splits whole units from minor units before
 * handing only the whole part to Intl for grouping.
 */

export interface Money {
  readonly amountMinor: string;
  readonly currency: string;
}

export type MoneyParse =
  | { readonly ok: true; readonly value: Money }
  | { readonly ok: false; readonly message: string };

const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const AMOUNT_PATTERN = /^-?(0|[1-9][0-9]{0,15})$/;
const INPUT_PATTERN = /^([0-9]{1,12})(?:\.([0-9]{1,2}))?$/;

export function isCurrency(value: string): boolean {
  return CURRENCY_PATTERN.test(value);
}

/** Parses operator input such as "12", "12.3" or "1,234.56" into minor units. */
export function parseMoneyInput(raw: string, currency: string): MoneyParse {
  if (!isCurrency(currency)) return { ok: false, message: 'Currency is not supported.' };
  const cleaned = raw.replace(/[,\s\u00a0]/g, '');
  if (cleaned.length === 0) return { ok: false, message: 'Enter an amount.' };
  if (!INPUT_PATTERN.test(cleaned)) {
    return { ok: false, message: 'Enter a non-negative amount with up to two decimals.' };
  }
  const match = INPUT_PATTERN.exec(cleaned);
  const whole = match?.[1] ?? '0';
  const fraction = (match?.[2] ?? '').padEnd(2, '0');
  const minor = BigInt(whole) * 100n + BigInt(fraction);
  if (minor <= 0n) return { ok: false, message: 'Enter an amount greater than zero.' };
  return { ok: true, value: { amountMinor: minor.toString(), currency } };
}

export function formatMoney(money: Money): string {
  if (!AMOUNT_PATTERN.test(money.amountMinor) || !isCurrency(money.currency)) {
    return `${money.currency} ${money.amountMinor}`;
  }
  const amount = BigInt(money.amountMinor);
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const whole = absolute / 100n;
  const minor = absolute % 100n;
  const grouped = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(whole);
  const fraction = minor.toString().padStart(2, '0');
  return `${negative ? '-' : ''}${currencyPrefix(money.currency)}${grouped}.${fraction}`;
}

function currencyPrefix(currency: string): string {
  try {
    const parts = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0);
    const symbol = parts.find((part) => part.type === 'currency')?.value;
    return symbol && symbol !== currency ? symbol : `${currency} `;
  } catch {
    return `${currency} `;
  }
}

export function addMoney(values: readonly Money[]): Money {
  let total = 0n;
  let currency = values[0]?.currency ?? 'GBP';
  for (const value of values) {
    if (value.currency !== currency) {
      throw new Error('cannot add amounts in different currencies');
    }
    total += BigInt(value.amountMinor);
    currency = value.currency;
  }
  return { amountMinor: total.toString(), currency };
}

export function multiplyMoney(money: Money, quantity: number): Money {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new Error('quantity must be a non-negative integer');
  }
  return {
    amountMinor: (BigInt(money.amountMinor) * BigInt(quantity)).toString(),
    currency: money.currency,
  };
}
