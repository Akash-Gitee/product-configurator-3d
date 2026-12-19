import type { ProductDefinition } from '../config/productTypes';
import { CONFIG_SCHEMA_VERSION, type DesignObject, type ProductConfiguration } from '../types/configuration';
import { createSection } from './configFactory';

/** Removes assets no design object references any more (keeps payloads small). */
export function pruneAssets(config: ProductConfiguration): ProductConfiguration {
  const used = new Set<string>();
  for (const s of Object.values(config.sections)) for (const o of s.objects) if (o.type === 'image') used.add(o.assetReference);
  const assets = Object.fromEntries(Object.entries(config.assets).filter(([id]) => used.has(id)));
  return { ...config, assets };
}

export function serializeConfiguration(config: ProductConfiguration, pretty = false): string {
  return JSON.stringify(pruneAssets(config), null, pretty ? 2 : 0);
}

export class ConfigurationParseError extends Error {}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

function validObject(o: unknown): o is DesignObject {
  if (!o || typeof o !== 'object') return false;
  const d = o as DesignObject;
  const base = typeof d.id === 'string' && [d.positionX, d.positionY, d.width, d.height, d.rotation, d.scale, d.zIndex].every(isNum);
  if (!base) return false;
  if ((d.scaleX !== undefined && (!isNum(d.scaleX) || d.scaleX < 0.05 || d.scaleX > 20)) ||
      (d.scaleY !== undefined && (!isNum(d.scaleY) || d.scaleY < 0.05 || d.scaleY > 20))) return false;
  if (d.type === 'text') return typeof d.content === 'string' && isNum(d.fontSize) && isColor(d.color);
  if (d.type === 'image') return typeof d.assetReference === 'string';
  return false;
}

/**
 * Parses and validates a serialized configuration against the product definition.
 * Unknown sections are dropped; missing sections are re-created; invalid objects are rejected.
 */
export function deserializeConfiguration(json: string, product: ProductDefinition): ProductConfiguration {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new ConfigurationParseError('File is not valid JSON.');
  }
  const c = raw as ProductConfiguration;
  if (!c || typeof c !== 'object') throw new ConfigurationParseError('Configuration must be an object.');
  if (c.schemaVersion !== CONFIG_SCHEMA_VERSION) throw new ConfigurationParseError(`Unsupported schema version: ${String(c.schemaVersion)}`);
  if (c.productId !== product.productId) throw new ConfigurationParseError('Configuration belongs to a different product.');

  const selectedOptions: Record<string, string> = {};
  for (const g of product.optionGroups) {
    const v = c.selectedOptions?.[g.id];
    selectedOptions[g.id] = g.values.some((x) => x.id === v) ? v : g.defaultValue;
  }

  const assets = c.assets && typeof c.assets === 'object' ? c.assets : {};
  const sections: ProductConfiguration['sections'] = {};
  for (const def of product.sections) {
    const s = c.sections?.[def.id];
    const fresh = createSection(def);
    if (!s) {
      sections[def.id] = fresh;
      continue;
    }
    const objects = Array.isArray(s.objects) ? s.objects.filter(validObject) : [];
    for (const o of objects) {
      if (o.type === 'image' && !assets[o.assetReference]) throw new ConfigurationParseError(`Missing image asset ${o.assetReference}`);
    }
    sections[def.id] = {
      ...fresh,
      backgroundColor: isColor(s.backgroundColor) ? s.backgroundColor : fresh.backgroundColor,
      objects,
    };
  }

  const quantity = Number.isInteger(c.quantity) && c.quantity >= 1 ? c.quantity : 1;
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    configId: typeof c.configId === 'string' ? c.configId : 'CFG-RESTORED',
    productId: product.productId,
    productName: product.productName,
    variant: product.resolveVariantId(selectedOptions),
    quantity,
    selectedOptions,
    sections,
    assets,
    pricing: null,
    metadata: {
      createdAt: c.metadata?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      modelAssetId: product.modelAssets.some((m) => m.id === c.metadata?.modelAssetId) ? c.metadata.modelAssetId : product.defaultModelAssetId,
      source: c.metadata?.source ?? 'import',
    },
  };
}

/** FNV-1a hash → short stable fingerprint of a design (used for configuration references). */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36).toUpperCase().padStart(7, '0');
}

/** Reference for orders/cart: config id + fingerprint of the exact design content. */
export function configurationReference(config: ProductConfiguration): string {
  const { pricing: _p, metadata: _m, ...content } = pruneAssets(config);
  return `${config.configId}-${fingerprint(JSON.stringify(content))}`;
}
