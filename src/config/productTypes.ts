import type { OptionGroupId, OptionValueId, SectionId } from '../types/configuration';

/**
 * Product *definition* (static catalogue data written by developers), as opposed to the
 * product *configuration* (customer-made, serializable). A new product = a new definition.
 */

export interface OptionValueDefinition {
  id: OptionValueId;
  label: string;
  description?: string;
}

export interface OptionGroupDefinition {
  id: OptionGroupId;
  label: string;
  defaultValue: OptionValueId;
  values: OptionValueDefinition[];
}

export type SectionGroup = 'Roof' | 'Valances' | 'Side walls' | 'Half walls';

/** Shape of the printable area drawn as a guide in the 2D editor. */
export type PrintAreaShape = 'rect' | 'roof-triangle';

export interface SectionDefinition {
  id: SectionId;
  label: string;
  shortLabel: string;
  group: SectionGroup;
  /** Logical design space size (independent of screen and texture resolution). */
  designWidth: number;
  designHeight: number;
  printArea: PrintAreaShape;
  /** Which side of the tent the section is on – used for camera focus. */
  side: 'front' | 'right' | 'back' | 'left' | 'top';
  /** Logical mesh ids produced by the scene's mesh mapper. */
  meshIds: string[];
  /** 'model' = carved out of the supplied GLB. 'procedural' = generated geometry (not in GLB). */
  geometrySource: 'model' | 'procedural';
  defaultBackground: string;
  /** Section is only available when this returns true for the selected options. */
  isActive: (options: Record<OptionGroupId, OptionValueId>) => boolean;
}

export interface ModelAssetDefinition {
  id: string;
  label: string;
  url: string;
  note: string;
}

export interface ProductDefinition {
  productId: string;
  productName: string;
  handle: string;
  currency: string;
  optionGroups: OptionGroupDefinition[];
  sections: SectionDefinition[];
  modelAssets: ModelAssetDefinition[];
  defaultModelAssetId: string;
  /** Real-world footprint the model is scaled to (metres). */
  footprintMeters: number;
  /** Resolves a commerce variant id from the selected options. */
  resolveVariantId: (options: Record<OptionGroupId, OptionValueId>) => string;
}
