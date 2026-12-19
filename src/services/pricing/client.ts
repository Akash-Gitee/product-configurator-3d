import type { ProductConfiguration } from '../../types/configuration';
import type { PricingErrorResponse, PricingQuoteRequest, PricingQuoteResponse } from './types';
import type { CurrencyCode } from './engine';

const ENDPOINT = (import.meta.env.VITE_PRICING_ENDPOINT as string | undefined) || '/api/pricing/quote';

export class PricingError extends Error {
  constructor(message: string, readonly details: string[] = [], readonly status = 0) {
    super(message);
  }
}

/** Builds the API request from the shared configuration (only the fields pricing needs). */
export function buildQuoteRequest(
  config: ProductConfiguration,
  activeSectionIds: string[],
  defaultBackgrounds: Record<string, string>,
  currency: CurrencyCode = 'USD',
): PricingQuoteRequest {
  const usedAssets = new Set<string>();
  const sections = activeSectionIds.map((id) => {
    const s = config.sections[id];
    let textCount = 0;
    let imageCount = 0;
    for (const o of s?.objects ?? []) {
      if (o.type === 'text') textCount++;
      else {
        imageCount++;
        usedAssets.add(o.assetReference);
      }
    }
    return {
      sectionId: id,
      textCount,
      imageCount,
      hasCustomBackground: !!s && s.backgroundColor.toLowerCase() !== (defaultBackgrounds[id] ?? '').toLowerCase(),
    };
  });
  return {
    productId: config.productId,
    variant: config.variant,
    selectedOptions: config.selectedOptions,
    quantity: config.quantity,
    currency,
    customizationDetails: { sections, uniqueImageAssets: usedAssets.size },
  };
}

export async function requestQuote(req: PricingQuoteRequest, signal?: AbortSignal): Promise<PricingQuoteResponse> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new PricingError('Pricing service unreachable. Check your connection and retry.');
  }
  const data = (await res.json().catch(() => null)) as PricingQuoteResponse | PricingErrorResponse | null;
  if (!res.ok || !data || 'error' in data) {
    const err = data && 'error' in data ? data.error : null;
    throw new PricingError(err?.message ?? `Pricing service error (HTTP ${res.status})`, err?.details ?? [], res.status);
  }
  return data;
}

/** Number-formatting locale per currency: INR uses Indian digit grouping (₹1,27,415.00). */
const LOCALE_BY_CURRENCY: Record<string, string> = { USD: 'en-US', INR: 'en-IN' };

const fmt = new Map<string, Intl.NumberFormat>();
/**
 * Formats an amount in its currency. `asCode` writes the ISO code instead of the symbol
 * ("INR 1,27,415.00") – used in the PDF, whose standard fonts cannot draw "₹".
 */
export function formatMoney(amount: number, currency = 'USD', asCode = false): string {
  const key = `${currency}|${asCode}`;
  if (!fmt.has(key))
    fmt.set(key, new Intl.NumberFormat(LOCALE_BY_CURRENCY[currency] ?? 'en-US', { style: 'currency', currency, currencyDisplay: asCode ? 'code' : 'symbol' }));
  return fmt.get(key)!.format(amount);
}

/** PDF-safe money: keeps "$" for USD, uses the ISO code for symbols outside the PDF font (e.g. ₹). */
export function formatMoneyForPdf(amount: number, currency = 'USD'): string {
  return formatMoney(amount, currency, currency !== 'USD');
}
