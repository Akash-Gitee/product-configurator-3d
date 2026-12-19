import type { ProductDefinition } from '../config/productTypes';
import type { AssetRecord, DesignObject, PricingSnapshot, ProductConfiguration, SectionId } from '../types/configuration';
import { createSection } from './configFactory';

/**
 * Single source of truth for the configurator. Every update is immutable, so untouched
 * sections keep their object identity – the 3D texture manager relies on this to redraw only
 * the sections that actually changed.
 */

type DistributivePartial<T> = T extends unknown ? Partial<Omit<T, 'id' | 'type'>> : never;
export type DesignObjectPatch = DistributivePartial<DesignObject>;

export type ConfigAction =
  | { type: 'SET_OPTION'; groupId: string; valueId: string }
  | { type: 'SET_QUANTITY'; quantity: number }
  | { type: 'SET_MODEL_ASSET'; modelAssetId: string }
  | { type: 'SET_BACKGROUND'; sectionId: SectionId; color: string; transient?: boolean }
  | { type: 'APPLY_BACKGROUND_TO_GROUP'; sectionIds: SectionId[]; color: string }
  | { type: 'ADD_OBJECT'; sectionId: SectionId; object: DesignObject; asset?: AssetRecord }
  | { type: 'UPDATE_OBJECT'; sectionId: SectionId; objectId: string; patch: DesignObjectPatch; transient?: boolean }
  | { type: 'DELETE_OBJECT'; sectionId: SectionId; objectId: string }
  | { type: 'REORDER_OBJECT'; sectionId: SectionId; objectId: string; direction: 'up' | 'down' | 'top' | 'bottom' }
  | { type: 'RESET_SECTION'; sectionId: SectionId }
  | { type: 'COPY_SECTION_DESIGN'; from: SectionId; to: SectionId[] }
  | { type: 'SET_PRICING'; pricing: PricingSnapshot | null }
  | { type: 'LOAD_CONFIGURATION'; config: ProductConfiguration }
  | { type: 'CHECKPOINT' }
  | { type: 'UNDO' }
  | { type: 'REDO' };

export interface HistoryState {
  past: ProductConfiguration[];
  present: ProductConfiguration;
  future: ProductConfiguration[];
}

const HISTORY_LIMIT = 60;

function touch(c: ProductConfiguration): ProductConfiguration {
  return { ...c, metadata: { ...c.metadata, updatedAt: new Date().toISOString() } };
}

function updateSection(c: ProductConfiguration, id: SectionId, fn: (s: ProductConfiguration['sections'][string]) => ProductConfiguration['sections'][string]) {
  const s = c.sections[id];
  if (!s) return c;
  return { ...c, sections: { ...c.sections, [id]: fn(s) } };
}

function normalizeZ(objects: DesignObject[]): DesignObject[] {
  return [...objects].sort((a, b) => a.zIndex - b.zIndex).map((o, i) => (o.zIndex === i ? o : { ...o, zIndex: i }));
}

export function configReducer(product: ProductDefinition) {
  function apply(c: ProductConfiguration, a: ConfigAction): ProductConfiguration {
    switch (a.type) {
      case 'SET_OPTION': {
        const group = product.optionGroups.find((g) => g.id === a.groupId);
        if (!group?.values.some((v) => v.id === a.valueId)) return c;
        const selectedOptions = { ...c.selectedOptions, [a.groupId]: a.valueId };
        return { ...c, selectedOptions, variant: product.resolveVariantId(selectedOptions) };
      }
      case 'SET_QUANTITY': {
        const q = Math.max(1, Math.min(500, Math.floor(a.quantity) || 1));
        return { ...c, quantity: q };
      }
      case 'SET_MODEL_ASSET':
        return { ...c, metadata: { ...c.metadata, modelAssetId: a.modelAssetId } };
      case 'SET_BACKGROUND':
        return updateSection(c, a.sectionId, (s) => ({ ...s, backgroundColor: a.color }));
      case 'APPLY_BACKGROUND_TO_GROUP':
        return a.sectionIds.reduce((acc, id) => updateSection(acc, id, (s) => ({ ...s, backgroundColor: a.color })), c);
      case 'ADD_OBJECT': {
        const withAsset = a.asset ? { ...c, assets: { ...c.assets, [a.asset.id]: a.asset } } : c;
        return updateSection(withAsset, a.sectionId, (s) => ({
          ...s,
          objects: [...s.objects, { ...a.object, zIndex: s.objects.length }],
        }));
      }
      case 'UPDATE_OBJECT':
        return updateSection(c, a.sectionId, (s) => ({
          ...s,
          objects: s.objects.map((o) => (o.id === a.objectId ? ({ ...o, ...a.patch } as DesignObject) : o)),
        }));
      case 'DELETE_OBJECT':
        return updateSection(c, a.sectionId, (s) => ({ ...s, objects: normalizeZ(s.objects.filter((o) => o.id !== a.objectId)) }));
      case 'REORDER_OBJECT':
        return updateSection(c, a.sectionId, (s) => {
          const sorted = normalizeZ(s.objects);
          const i = sorted.findIndex((o) => o.id === a.objectId);
          if (i < 0) return s;
          const [item] = sorted.splice(i, 1);
          const target = a.direction === 'top' ? sorted.length : a.direction === 'bottom' ? 0 : a.direction === 'up' ? Math.min(sorted.length, i + 1) : Math.max(0, i - 1);
          sorted.splice(target, 0, item);
          return { ...s, objects: sorted.map((o, z) => ({ ...o, zIndex: z })) };
        });
      case 'RESET_SECTION': {
        const def = product.sections.find((d) => d.id === a.sectionId);
        return def ? { ...c, sections: { ...c.sections, [a.sectionId]: createSection(def) } } : c;
      }
      case 'COPY_SECTION_DESIGN': {
        const src = c.sections[a.from];
        if (!src) return c;
        return a.to.reduce(
          (acc, id) =>
            updateSection(acc, id, (s) => {
              // Scale object positions into the target's design space.
              const sx = s.designWidth / src.designWidth;
              const sy = s.designHeight / src.designHeight;
              const k = Math.min(sx, sy);
              return {
                ...s,
                backgroundColor: src.backgroundColor,
                objects: src.objects.map((o) => ({ ...o, id: `${o.id}_${id}`, positionX: o.positionX * sx, positionY: o.positionY * sy, scale: o.scale * k })),
              };
            }),
          c,
        );
      }
      case 'SET_PRICING':
        return { ...c, pricing: a.pricing };
      default:
        return c;
    }
  }

  return function historyReducer(state: HistoryState, a: ConfigAction): HistoryState {
    switch (a.type) {
      case 'UNDO': {
        if (!state.past.length) return state;
        const prev = state.past[state.past.length - 1];
        return { past: state.past.slice(0, -1), present: { ...prev, pricing: state.present.pricing }, future: [state.present, ...state.future] };
      }
      case 'REDO': {
        if (!state.future.length) return state;
        const [next, ...rest] = state.future;
        return { past: [...state.past, state.present], present: { ...next, pricing: state.present.pricing }, future: rest };
      }
      case 'CHECKPOINT':
        return { ...state, past: [...state.past, state.present].slice(-HISTORY_LIMIT), future: [] };
      case 'LOAD_CONFIGURATION':
        return { past: [...state.past, state.present].slice(-HISTORY_LIMIT), present: a.config, future: [] };
      case 'SET_PRICING':
        return { ...state, present: apply(state.present, a) };
      default: {
        const next = apply(state.present, a);
        if (next === state.present) return state;
        const transient = 'transient' in a && a.transient;
        return {
          past: transient ? state.past : [...state.past, state.present].slice(-HISTORY_LIMIT),
          present: touch(next),
          future: transient ? state.future : [],
        };
      }
    }
  };
}
