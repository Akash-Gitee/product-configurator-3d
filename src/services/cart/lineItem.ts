import type { ProductDefinition } from '../../config/productTypes';
import type { ProductConfiguration } from '../../types/configuration';
import type { PricingQuoteResponse } from '../pricing/types';
import { activeSections } from '../../state/configFactory';
import { configurationReference, serializeConfiguration } from '../../state/serialization';
import type { CartLineInput } from './types';

/** Short human summary of each active section, used in the cart and the order. */
export function sectionSummary(product: ProductDefinition, config: ProductConfiguration): string {
  return activeSections(product, config)
    .map((def) => {
      const s = config.sections[def.id];
      const t = s.objects.filter((o) => o.type === 'text').length;
      const i = s.objects.length - t;
      const parts = [s.backgroundColor.toUpperCase()];
      if (t) parts.push(`${t} text`);
      if (i) parts.push(`${i} image`);
      return `${def.shortLabel}: ${parts.join(', ')}`;
    })
    .join(' | ');
}

/**
 * Builds a Shopify-compatible line item. Visible properties are what the customer and the
 * merchant see on the order; "_" properties are hidden at checkout but stored on the order and
 * let production fetch the full design via the configuration reference.
 */
export function buildCartLine(product: ProductDefinition, config: ProductConfiguration, quote: PricingQuoteResponse, thumbnail?: string): { line: CartLineInput; configRef: string } {
  const configRef = configurationReference(config);
  const optionLabel = (gid: string) => product.optionGroups.find((g) => g.id === gid)?.values.find((v) => v.id === config.selectedOptions[gid])?.label ?? '';
  const properties: Record<string, string> = {
    Size: optionLabel('size'),
    'Side Walls': optionLabel('sideWalls'),
    'Half Walls': optionLabel('halfWalls'),
    Design: sectionSummary(product, config).slice(0, 1000),
    'Configuration Ref': configRef,
    _config_ref: configRef,
    _config_schema: String(config.schemaVersion),
    _product_id: config.productId,
    _variant_id: config.variant,
    _quote_id: quote.quoteId,
    _quoted_unit_price: quote.unitPrice.toFixed(2),
    _quote_currency: quote.currency,
    _quote_is_mock: 'true',
  };
  return {
    configRef,
    line: {
      merchandiseId: config.variant,
      productId: config.productId,
      quantity: config.quantity,
      properties,
      title: product.productName,
      variantTitle: [optionLabel('size'), optionLabel('sideWalls'), optionLabel('halfWalls')].join(' / '),
      quotedUnitPrice: quote.total / quote.quantity,
      currency: quote.currency,
      thumbnail,
    },
  };
}

const SNAPSHOT_KEY = 'canopy-configurator:snapshots';

/**
 * MOCK configuration repository: stores the full design JSON under its reference.
 * In production this is a backend endpoint (POST /api/configurations) so the order's
 * `_config_ref` can be resolved by the production team / an order webhook.
 */
export function saveConfigurationSnapshot(ref: string, config: ProductConfiguration): boolean {
  try {
    const all = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || '{}') as Record<string, string>;
    all[ref] = serializeConfiguration(config);
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - 10))) delete all[k];
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}

export function loadConfigurationSnapshot(ref: string): string | null {
  try {
    return (JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || '{}') as Record<string, string>)[ref] ?? null;
  } catch {
    return null;
  }
}
