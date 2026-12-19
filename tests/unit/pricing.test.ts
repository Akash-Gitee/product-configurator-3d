import { describe, expect, it } from 'vitest';
import { calculateQuote, handleQuoteHttp, validateQuoteRequest } from '../../src/services/pricing/engine';
import type { PricingQuoteRequest, PricingQuoteResponse } from '../../src/services/pricing/types';

const base = (over: Partial<PricingQuoteRequest> = {}): PricingQuoteRequest => ({
  productId: 'gid://shopify/Product/8800000000001',
  variant: 'gid://shopify/ProductVariant/45000000000000',
  selectedOptions: { size: 'frame', sideWalls: 'none', halfWalls: 'none' },
  quantity: 1,
  customizationDetails: { sections: [], uniqueImageAssets: 0 },
  ...over,
});
const quote = (r: PricingQuoteRequest) => calculateQuote(r) as PricingQuoteResponse;

describe('pricing engine (mock)', () => {
  it('prices the base variant', () => {
    const q = quote(base());
    expect(q.unitPrice).toBe(899);
    expect(q.total).toBe(899);
    expect(q.isMock).toBe(true);
  });

  it('adds size, wall and half-wall options', () => {
    expect(quote(base({ selectedOptions: { size: 'canopy-only', sideWalls: 'none', halfWalls: 'none' } })).total).toBe(549);
    expect(quote(base({ selectedOptions: { size: 'light-up-frame', sideWalls: 'three-double', halfWalls: 'set2-double' } })).total).toBe(549 + 950 + 899 + 349);
  });

  it('charges artwork per printed panel and setup per unique image', () => {
    const q = quote(
      base({
        customizationDetails: {
          sections: [
            { sectionId: 'roof-front', textCount: 1, imageCount: 1, hasCustomBackground: true },
            { sectionId: 'roof-back', textCount: 0, imageCount: 0, hasCustomBackground: true },
            { sectionId: 'valance-front', textCount: 2, imageCount: 0, hasCustomBackground: false },
          ],
          uniqueImageAssets: 1,
        },
      }),
    );
    expect(q.printingCharges).toBe(24); // colour-only panel is free
    expect(q.customizationCharges).toBe(25);
    expect(q.unitPrice).toBe(899 + 24 + 25);
  });

  it('applies quantity breaks', () => {
    expect(quote(base({ quantity: 1 })).discountRate).toBe(0);
    expect(quote(base({ quantity: 2 })).discountRate).toBe(0.05);
    expect(quote(base({ quantity: 5 })).total).toBe(4045.5);
    expect(quote(base({ quantity: 10 })).discountRate).toBe(0.15);
  });

  it('quotes in USD by default and in INR on request (fixed mock rate 85)', () => {
    expect(quote(base()).currency).toBe('USD');
    expect(quote(base()).exchangeRate).toBe(1);
    const inr = quote(base({ currency: 'INR' }));
    expect(inr.currency).toBe('INR');
    expect(inr.exchangeRate).toBe(85);
    expect(inr.total).toBe(899 * 85); // 76,415
    expect(quote(base({ currency: 'INR', selectedOptions: { size: 'light-up-frame', sideWalls: 'none', halfWalls: 'none' } })).total).toBe((549 + 950) * 85);
  });

  it('INR lines add up exactly, including per-panel charges and discounts', () => {
    const q = quote(
      base({
        currency: 'INR',
        quantity: 5,
        customizationDetails: { sections: [{ sectionId: 'roof-front', textCount: 1, imageCount: 1, hasCustomBackground: false }], uniqueImageAssets: 1 },
      }),
    );
    expect(q.unitPrice).toBe((899 + 12 + 25) * 85);
    expect(q.unitPrice).toBe(q.lines.filter((l) => l.category !== 'discount').reduce((s, l) => s + l.amount, 0));
    expect(q.discountRate).toBe(0.1);
    expect(q.total).toBe(q.subtotal - q.discount);
    expect(q.total).toBe(Math.round(q.unitPrice * 5 * 0.9 * 100) / 100);
  });

  it('rejects unsupported currencies', () => {
    const v = validateQuoteRequest({ ...base(), currency: 'EUR' });
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors.join()).toMatch(/currency "EUR" is not supported/);
    expect(handleQuoteHttp('POST', { ...base(), currency: 'EUR' }).status).toBe(400);
  });

  it('validates input', () => {
    const v = validateQuoteRequest({ ...base(), quantity: 0, selectedOptions: { size: 'xl', sideWalls: 'none', halfWalls: 'none' } });
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors.join()).toMatch(/quantity.*size|size.*quantity/s);
    expect(handleQuoteHttp('GET', null).status).toBe(405);
    expect(handleQuoteHttp('POST', { nope: 1 }).status).toBe(400);
    expect(handleQuoteHttp('POST', base({ productId: 'other' })).status).toBe(404);
    expect(handleQuoteHttp('POST', base()).status).toBe(200);
  });
});
