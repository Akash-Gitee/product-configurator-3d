/**
 * Serializable product-configuration schema.
 *
 * Rules:
 *  - Nothing in here may reference Three.js or DOM objects. The configuration is plain JSON
 *    so it can be persisted, sent to a pricing API, attached to a cart line and restored.
 *  - Coordinates of design objects are expressed in the section's *logical* design space
 *    (designWidth × designHeight), never in screen pixels or texture pixels.
 */

export const CONFIG_SCHEMA_VERSION = 1 as const;

export type SectionId = string;
export type OptionGroupId = string;
export type OptionValueId = string;

interface DesignObjectBase {
  id: string;
  /** Centre of the object in logical design coordinates. */
  positionX: number;
  positionY: number;
  /** Un-scaled box size in logical units. Rendered size = width * scale. */
  width: number;
  height: number;
  /** Degrees, clockwise. */
  rotation: number;
  /** Uniform scale factor (resize handles change this). */
  scale: number;
  /** Optional independent axis scales; absent in older saved design files. */
  scaleX?: number;
  scaleY?: number;
  zIndex: number;
  opacity: number;
}

export interface TextDesignObject extends DesignObjectBase {
  type: 'text';
  content: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: 400 | 700;
  fontStyle: 'normal' | 'italic';
  color: string;
  textAlign: 'left' | 'center' | 'right';
  strokeColor: string | null;
  strokeWidth: number;
}

export interface ImageDesignObject extends DesignObjectBase {
  type: 'image';
  /** Reference into ProductConfiguration.assets. */
  assetReference: string;
  /** Original file name, kept for production / PDF. */
  content: string;
}

export type DesignObject = TextDesignObject | ImageDesignObject;
export type DesignObjectType = DesignObject['type'];

export interface SectionConfiguration {
  sectionId: SectionId;
  /** Logical mesh identifiers (stable names produced by the mesh mapper), not Three.js objects. */
  meshIds: string[];
  backgroundColor: string;
  designWidth: number;
  designHeight: number;
  objects: DesignObject[];
}

export interface AssetRecord {
  id: string;
  fileName: string;
  mimeType: string;
  /** Data URL. In a production system this would be an uploaded-file URL (e.g. Shopify Files / S3). */
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface PricingSnapshot {
  quoteId: string;
  currency: string;
  unitPrice: number;
  total: number;
  quantity: number;
  calculatedAt: string;
  isMock: boolean;
}

export interface ProductConfiguration {
  schemaVersion: typeof CONFIG_SCHEMA_VERSION;
  configId: string;
  productId: string;
  productName: string;
  /** Commerce variant id (Shopify-style GID) resolved from selectedOptions. */
  variant: string;
  quantity: number;
  selectedOptions: Record<OptionGroupId, OptionValueId>;
  sections: Record<SectionId, SectionConfiguration>;
  assets: Record<string, AssetRecord>;
  pricing: PricingSnapshot | null;
  metadata: {
    createdAt: string;
    updatedAt: string;
    modelAssetId: string;
    source: string;
  };
}
