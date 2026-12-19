/**
 * Pricing API contract: POST /api/pricing/quote
 * Shared by the browser client, the dev/preview middleware and the serverless function.
 */

export interface SectionCustomizationSummary {
  sectionId: string;
  textCount: number;
  imageCount: number;
  hasCustomBackground: boolean;
}

export interface PricingQuoteRequest {
  productId: string;
  variant: string;
  selectedOptions: Record<string, string>;
  quantity: number;
  /** ISO 4217 code of the currency to quote in ("USD" | "INR"). Defaults to USD. */
  currency?: 'USD' | 'INR';
  customizationDetails: {
    sections: SectionCustomizationSummary[];
    uniqueImageAssets: number;
  };
}

export interface PriceLine {
  code: string;
  label: string;
  /** Per-unit amount, in major currency units. */
  amount: number;
  category: 'base' | 'variant' | 'option' | 'printing' | 'customization' | 'discount';
}

export interface PricingQuoteResponse {
  /** Set in the browser only when the pricing API is unavailable and the mock engine is used locally. */
  source?: 'api' | 'local-fallback';
  quoteId: string;
  currency: string;
  /** Units of `currency` per 1 USD used for this quote (fixed mock rate). 1 for USD. */
  exchangeRate: number;
  isMock: true;
  basePrice: number;
  variantPrice: number;
  optionCharges: number;
  printingCharges: number;
  customizationCharges: number;
  /** Per-unit price before quantity discount. */
  unitPrice: number;
  quantity: number;
  subtotal: number;
  discountRate: number;
  discount: number;
  total: number;
  lines: PriceLine[];
  calculatedAt: string;
  expiresAt: string;
}

export interface PricingErrorResponse {
  error: { code: 'VALIDATION_ERROR' | 'UNKNOWN_PRODUCT' | 'INTERNAL'; message: string; details?: string[] };
}
