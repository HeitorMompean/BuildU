// R07-C: exact money formatting for admin views.
//
// The contract carries integer minor units as a decimal string plus an ISO
// 4217 currency. Formatting splits that string directly, so no value is ever
// passed through binary floating point. The currency code is always shown
// because an operator may see several currencies in one queue.

/** ISO 4217 exponents that differ from the usual 2. */
const CURRENCY_EXPONENTS: Readonly<Record<string, number>> = {
  BHD: 3,
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JOD: 3,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  KWD: 3,
  OMR: 3,
  PYG: 0,
  RWF: 0,
  TND: 3,
  UGX: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
};

export const MINOR_AMOUNT_PATTERN = /^\d{1,15}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats `amountMinor` as `CUR 1,234.56`. Returns an em dash for a malformed
 * amount or currency so a bad value is visible rather than silently zero.
 */
export function formatMinorUnits(amountMinor: string, currency: string): string {
  if (!MINOR_AMOUNT_PATTERN.test(amountMinor) || !CURRENCY_PATTERN.test(currency)) return '—';
  const exponent = CURRENCY_EXPONENTS[currency] ?? 2;
  const padded = amountMinor.padStart(exponent + 1, '0');
  const whole = padded.slice(0, padded.length - exponent);
  const fraction = exponent === 0 ? '' : `.${padded.slice(padded.length - exponent)}`;
  return `${currency} ${groupThousands(whole)}${fraction}`;
}

/** A whole amount (no minor units) is invalid for the money contract. */
export function isAmountMinor(value: string): boolean {
  return MINOR_AMOUNT_PATTERN.test(value);
}
