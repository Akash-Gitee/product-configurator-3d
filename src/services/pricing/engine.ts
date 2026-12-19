import type { PriceLine, PricingErrorResponse, PricingQuoteRequest, PricingQuoteResponse } from './types';

/*
 * This file deliberately has NO runtime imports of other project files: it is loaded both by the
 * Vite config (dev/preview middleware) and by the Vercel serverless function (api/pricing/quote.ts),
 * whose compilers resolve relative import paths differently. Type-only imports are erased.
 */

/**
 * MOCK PRICE TABLE – illustrative numbers only, NOT the reference store's commercial prices.
 * (The reference product page could not be read during development; see README.)
 * In production this table would live server-side (or in Shopify variant prices) and be the
 * only authority for prices.
 */
export const MOCK_PRICING_TABLE = {
  productId: 'gid://shopify/Product/8800000000001',
  currency: 'USD',
  /** Printed 10x10 canopy top (roof + 4 valances) – full-colour dye sublimation included. */
  basePrice: 549,
  size: {
    frame: { label: 'Steel frame', price: 350 },
    'canopy-only': { label: 'No frame', price: 0 },
    'light-up-frame': { label: 'Light-up LED frame', price: 950 },
  } as Record<string, { label: string; price: number }>,
  sideWalls: {
    none: { label: 'No side walls', price: 0 },
    'one-single': { label: '1 side wall, single sided', price: 229 },
    'three-single': { label: '3 side walls, single sided', price: 629 },
    'one-double': { label: '1 side wall, double sided', price: 329 },
    'three-double': { label: '3 side walls, double sided', price: 899 },
  } as Record<string, { label: string; price: number }>,
  halfWalls: {
    none: { label: 'No half walls', price: 0 },
    'set2-single': { label: 'Half walls ×2, single sided', price: 249 },
    'set2-double': { label: 'Half walls ×2, double sided', price: 349 },
  } as Record<string, { label: string; price: number }>,
  /** Per printed panel that carries artwork (text or image); colour-only panels are free. */
  artworkPanelCharge: 12,
  /** One-off artwork prep per unique uploaded image/logo (per unit, amortised for simplicity). */
  imageSetupCharge: 25,
  /** Quantity breaks, highest matching threshold wins. */
  quantityDiscounts: [
    { minQty: 10, rate: 0.15 },
    { minQty: 5, rate: 0.1 },
    { minQty: 2, rate: 0.05 },
  ],
  maxQuantity: 500,
  quoteTtlMinutes: 30,
};

/**
 * Supported quote currencies. The price table above is maintained in USD (the base currency);
 * other currencies are converted with a FIXED MOCK exchange rate – not a live FX rate.
 * `listPriceDecimals` controls how converted list prices are rounded (whole rupees for INR).
 * A real store would use per-market price lists (e.g. Shopify Markets) instead of conversion.
 */
export const CURRENCIES = {
  USD: { code: 'USD', symbol: '$', label: 'US Dollar', rateFromUsd: 1, listPriceDecimals: 2 },
  INR: { code: 'INR', symbol: '₹', label: 'Indian Rupee', rateFromUsd: 85, listPriceDecimals: 0 },
} as const;
export type CurrencyCode = keyof typeof CURRENCIES;
export const BASE_CURRENCY: CurrencyCode = 'USD';
export const isSupportedCurrency = (c: unknown): c is CurrencyCode => typeof c === 'string' && c in CURRENCIES;

/** Converts a USD list price into the target currency, rounded the way list prices are shown. */
export function convertListPrice(amountUsd: number, currency: CurrencyCode): number {
  const c = CURRENCIES[currency];
  const f = 10 ** c.listPriceDecimals;
  return Math.round(amountUsd * c.rateFromUsd * f) / f;
}

/**
 * Pure pricing engine. Runs server-side (Vite middleware / Vercel function). It is framework-free
 * so the same code can be unit tested and later swapped for a real backend.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

export function validateQuoteRequest(body: unknown): { ok: true; value: PricingQuoteRequest } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const t = MOCK_PRICING_TABLE;
  if (!body || typeof body !== 'object') return { ok: false, errors: ['Request body must be a JSON object'] };
  const b = body as Partial<PricingQuoteRequest>;
  if (typeof b.productId !== 'string' || !b.productId) errors.push('productId is required');
  if (typeof b.variant !== 'string' || !b.variant) errors.push('variant is required');
  if (!Number.isInteger(b.quantity) || (b.quantity as number) < 1 || (b.quantity as number) > t.maxQuantity)
    errors.push(`quantity must be an integer between 1 and ${t.maxQuantity}`);
  const o = b.selectedOptions;
  if (!o || typeof o !== 'object') errors.push('selectedOptions is required');
  else {
    if (!(o.size in t.size)) errors.push(`selectedOptions.size "${o.size}" is not valid`);
    if (!(o.sideWalls in t.sideWalls)) errors.push(`selectedOptions.sideWalls "${o.sideWalls}" is not valid`);
    if (!(o.halfWalls in t.halfWalls)) errors.push(`selectedOptions.halfWalls "${o.halfWalls}" is not valid`);
  }
  const c = b.customizationDetails;
  if (!c || !Array.isArray(c.sections)) errors.push('customizationDetails.sections must be an array');
  else {
    if (c.sections.length > 64) errors.push('too many sections');
    for (const s of c.sections) {
      if (!s || typeof s.sectionId !== 'string') errors.push('each section needs a sectionId');
      else if (![s.textCount, s.imageCount].every((n) => Number.isInteger(n) && n >= 0 && n < 1000))
        errors.push(`section ${s.sectionId}: invalid object counts`);
    }
    if (!Number.isInteger(c.uniqueImageAssets) || c.uniqueImageAssets < 0) errors.push('customizationDetails.uniqueImageAssets must be a non-negative integer');
  }
  if (b.currency !== undefined && !isSupportedCurrency(b.currency))
    errors.push(`currency "${String(b.currency)}" is not supported (use ${Object.keys(CURRENCIES).join(' or ')})`);
  return errors.length ? { ok: false, errors } : { ok: true, value: b as PricingQuoteRequest };
}

let quoteCounter = 0;

export function calculateQuote(req: PricingQuoteRequest, now = new Date()): PricingQuoteResponse | PricingErrorResponse {
  const t = MOCK_PRICING_TABLE;
  if (req.productId !== t.productId) return { error: { code: 'UNKNOWN_PRODUCT', message: `Unknown product ${req.productId}` } };

  const currency: CurrencyCode = req.currency ?? BASE_CURRENCY;
  // Every list price is converted (and rounded) individually, so the lines always add up exactly.
  const p = (usd: number) => convertListPrice(usd, currency);

  const basePrice = p(t.basePrice);
  const sizePrice = p(t.size[req.selectedOptions.size].price);
  const wallsPrice = p(t.sideWalls[req.selectedOptions.sideWalls].price);
  const halfPrice = p(t.halfWalls[req.selectedOptions.halfWalls].price);

  const printedPanels = req.customizationDetails.sections.filter((s) => s.textCount + s.imageCount > 0).length;
  const printingCharges = round2(printedPanels * p(t.artworkPanelCharge));
  const imageCount = req.customizationDetails.uniqueImageAssets;
  const customizationCharges = round2(imageCount * p(t.imageSetupCharge));

  // Labels are currency-neutral; amounts carry the currency.
  const lines: PriceLine[] = [
    { code: 'BASE', label: 'Printed 10x10 canopy top', amount: basePrice, category: 'base' },
    { code: `SIZE_${req.selectedOptions.size}`, label: t.size[req.selectedOptions.size].label, amount: sizePrice, category: 'variant' },
  ];
  if (wallsPrice) lines.push({ code: `WALLS_${req.selectedOptions.sideWalls}`, label: t.sideWalls[req.selectedOptions.sideWalls].label, amount: wallsPrice, category: 'option' });
  if (halfPrice) lines.push({ code: `HALF_${req.selectedOptions.halfWalls}`, label: t.halfWalls[req.selectedOptions.halfWalls].label, amount: halfPrice, category: 'option' });
  if (printingCharges)
    lines.push({ code: 'ARTWORK_PANELS', label: `Artwork on ${printedPanels} panel${printedPanels > 1 ? 's' : ''}`, amount: printingCharges, category: 'printing' });
  if (customizationCharges)
    lines.push({ code: 'IMAGE_SETUP', label: `Logo/image setup x ${imageCount}`, amount: customizationCharges, category: 'customization' });

  const optionCharges = round2(wallsPrice + halfPrice);
  const unitPrice = round2(basePrice + sizePrice + optionCharges + printingCharges + customizationCharges);
  const subtotal = round2(unitPrice * req.quantity);
  const discountRate = t.quantityDiscounts.find((d) => req.quantity >= d.minQty)?.rate ?? 0;
  const discount = round2(subtotal * discountRate);
  if (discount) lines.push({ code: 'QTY_DISCOUNT', label: `Quantity discount ${Math.round(discountRate * 100)}%`, amount: -round2(discount / req.quantity), category: 'discount' });

  quoteCounter = (quoteCounter + 1) % 100000;
  return {
    quoteId: `Q-${now.getTime().toString(36).toUpperCase()}-${quoteCounter}`,
    currency,
    exchangeRate: CURRENCIES[currency].rateFromUsd,
    isMock: true,
    basePrice,
    variantPrice: sizePrice,
    optionCharges,
    printingCharges,
    customizationCharges,
    unitPrice,
    quantity: req.quantity,
    subtotal,
    discountRate,
    discount,
    total: round2(subtotal - discount),
    lines,
    calculatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + t.quoteTtlMinutes * 60000).toISOString(),
  };
}

/** Framework-agnostic request handler: returns HTTP status + JSON body. */
export function handleQuoteHttp(method: string, body: unknown): { status: number; json: PricingQuoteResponse | PricingErrorResponse } {
  if (method !== 'POST') return { status: 405, json: { error: { code: 'VALIDATION_ERROR', message: 'Use POST' } } };
  const v = validateQuoteRequest(body);
  if (!v.ok) return { status: 400, json: { error: { code: 'VALIDATION_ERROR', message: 'Invalid quote request', details: v.errors } } };
  try {
    const result = calculateQuote(v.value);
    return { status: 'error' in result ? 404 : 200, json: result };
  } catch (e) {
    return { status: 500, json: { error: { code: 'INTERNAL', message: (e as Error).message } } };
  }
}
