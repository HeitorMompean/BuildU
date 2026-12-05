import type { CreateQuoteBody } from './api.js';
import { addMoney, formatMoney, multiplyMoney, parseMoneyInput, type Money } from './money.js';
import type { FieldErrors } from '../workers/profile.js';

export interface LineItemDraft {
  readonly description: string;
  readonly quantity: string;
  readonly unitPrice: string;
}

export interface PricedLineItem {
  readonly description: string;
  readonly quantity: number;
  readonly unitPrice: Money;
  readonly amount: Money;
}

export type QuotePricing =
  | {
      readonly ok: true;
      readonly lines: readonly PricedLineItem[];
      readonly total: Money;
    }
  | { readonly ok: false; readonly errors: FieldErrors };

export const MAX_LINE_ITEMS = 20;
export const MAX_QUANTITY = 999;
export const DESCRIPTION_MAX = 200;
export const MESSAGE_MAX = 1_000;
export const MAX_QUOTE_MINOR = 9_000_000_000_000n;

/**
 * Prices every line and the total with integer minor units. The server
 * recomputes the same amounts; the client value is displayed only so the
 * worker can confirm exactly what will be submitted.
 */
export function priceLineItems(
  drafts: readonly LineItemDraft[],
  currency: string,
): QuotePricing {
  const errors: Record<string, string> = {};
  const lines: PricedLineItem[] = [];

  if (drafts.length === 0) {
    return { ok: false, errors: { lineItems: 'Add at least one line item.' } };
  }
  if (drafts.length > MAX_LINE_ITEMS) {
    return {
      ok: false,
      errors: { lineItems: `Keep the quote to ${MAX_LINE_ITEMS} lines or fewer.` },
    };
  }

  for (const [index, draft] of drafts.entries()) {
    const description = draft.description.trim();
    if (description.length === 0) {
      errors[`lineItems.${index}.description`] = 'Describe this line.';
      continue;
    }
    if (description.length > DESCRIPTION_MAX) {
      errors[`lineItems.${index}.description`] = `Keep descriptions under ${DESCRIPTION_MAX} characters.`;
      continue;
    }
    if (!/^\d{1,3}$/.test(draft.quantity.trim())) {
      errors[`lineItems.${index}.quantity`] = 'Quantity must be a whole number.';
      continue;
    }
    const quantity = Number(draft.quantity);
    if (quantity < 1 || quantity > MAX_QUANTITY) {
      errors[`lineItems.${index}.quantity`] = `Quantity must be between 1 and ${MAX_QUANTITY}.`;
      continue;
    }
    const unit = parseMoneyInput(draft.unitPrice, currency);
    if (!unit.ok) {
      errors[`lineItems.${index}.unitPrice`] = unit.message;
      continue;
    }
    lines.push({
      description,
      quantity,
      unitPrice: unit.value,
      amount: multiplyMoney(unit.value, quantity),
    });
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const total = addMoney(lines.map((line) => line.amount));
  if (BigInt(total.amountMinor) > MAX_QUOTE_MINOR) {
    return { ok: false, errors: { lineItems: 'That quote total is too large.' } };
  }
  return { ok: true, lines, total };
}

export interface QuoteValidity {
  readonly label: string;
  readonly validUntil: string;
}

/** Expiry presets; the chosen instant is always in the future. */
export function validityOptions(now: number): readonly QuoteValidity[] {
  const options: QuoteValidity[] = [];
  for (const hours of [24, 72, 168]) {
    options.push({
      label: hours === 24 ? '24 hours' : hours === 72 ? '3 days' : '7 days',
      validUntil: new Date(now + hours * 3_600_000).toISOString(),
    });
  }
  return options;
}

export function buildQuoteBody(
  priced: readonly PricedLineItem[],
  validUntil: string,
  message: string,
): CreateQuoteBody {
  const trimmed = message.trim();
  const body: CreateQuoteBody = {
    lineItems: priced.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitAmountMinor: line.unitPrice.amountMinor,
    })),
    validUntil,
  };
  if (trimmed.length > 0) body.message = trimmed;
  return body;
}

export function totalLabel(priced: readonly PricedLineItem[]): string {
  if (priced.length === 0) return '—';
  return formatMoney(addMoney(priced.map((line) => line.amount)));
}
