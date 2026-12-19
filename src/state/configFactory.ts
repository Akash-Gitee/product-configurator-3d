import type { ProductDefinition, SectionDefinition } from '../config/productTypes';
import { CONFIG_SCHEMA_VERSION, type ProductConfiguration, type SectionConfiguration } from '../types/configuration';

export function uid(prefix = 'obj'): string {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rnd}`;
}

export function newConfigId(now = new Date()): string {
  const d = now.toISOString().slice(0, 10).replace(/-/g, '');
  const rnd = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `CFG-${d}-${rnd}`;
}

export function createSection(def: SectionDefinition): SectionConfiguration {
  return {
    sectionId: def.id,
    meshIds: [...def.meshIds],
    backgroundColor: def.defaultBackground,
    designWidth: def.designWidth,
    designHeight: def.designHeight,
    objects: [],
  };
}

export function createConfiguration(product: ProductDefinition, now = new Date()): ProductConfiguration {
  const selectedOptions = Object.fromEntries(product.optionGroups.map((g) => [g.id, g.defaultValue]));
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    configId: newConfigId(now),
    productId: product.productId,
    productName: product.productName,
    variant: product.resolveVariantId(selectedOptions),
    quantity: 1,
    selectedOptions,
    sections: Object.fromEntries(product.sections.map((s) => [s.id, createSection(s)])),
    assets: {},
    pricing: null,
    metadata: {
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      modelAssetId: product.defaultModelAssetId,
      source: 'canopy-configurator@1',
    },
  };
}

export function activeSections(product: ProductDefinition, config: ProductConfiguration): SectionDefinition[] {
  return product.sections.filter((s) => s.isActive(config.selectedOptions));
}
