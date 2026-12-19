import type { ProductDefinition, SectionDefinition } from '../productTypes';
import type { OptionGroupId, OptionValueId } from '../../types/configuration';

type Opts = Record<OptionGroupId, OptionValueId>;

export const SIZE = { FRAME: 'frame', CANOPY_ONLY: 'canopy-only', LIGHT_UP: 'light-up-frame' } as const;
export const SIDE_WALLS = {
  NONE: 'none',
  ONE_SINGLE: 'one-single',
  THREE_SINGLE: 'three-single',
  ONE_DOUBLE: 'one-double',
  THREE_DOUBLE: 'three-double',
} as const;
export const HALF_WALLS = { NONE: 'none', SINGLE: 'set2-single', DOUBLE: 'set2-double' } as const;

export type WallSide = 'front' | 'right' | 'back' | 'left';

/** Which sides carry a full side wall for the selected option. One wall = back wall. */
export function fullWallSides(opts: Opts): WallSide[] {
  const v = opts.sideWalls;
  if (v === SIDE_WALLS.ONE_SINGLE || v === SIDE_WALLS.ONE_DOUBLE) return ['back'];
  if (v === SIDE_WALLS.THREE_SINGLE || v === SIDE_WALLS.THREE_DOUBLE) return ['back', 'left', 'right'];
  return [];
}
export const isDoubleSidedWalls = (opts: Opts) =>
  opts.sideWalls === SIDE_WALLS.ONE_DOUBLE || opts.sideWalls === SIDE_WALLS.THREE_DOUBLE;
export const hasHalfWalls = (opts: Opts) => opts.halfWalls !== HALF_WALLS.NONE && !!opts.halfWalls;
export const isDoubleSidedHalfWalls = (opts: Opts) => opts.halfWalls === HALF_WALLS.DOUBLE;

/**
 * Placement of the two half walls: preferably left + right; sides already occupied by a full
 * wall are skipped, falling back to the front. Returns one entry per half wall (null = no free side).
 */
export function halfWallPlacement(opts: Opts): [WallSide | null, WallSide | null] {
  if (!hasHalfWalls(opts)) return [null, null];
  const occupied = new Set(fullWallSides(opts));
  const free = (['left', 'right', 'front'] as WallSide[]).filter((s) => !occupied.has(s));
  return [free[0] ?? null, free[1] ?? null];
}

const ROOF = { designWidth: 1200, designHeight: 800, printArea: 'roof-triangle' as const };
const VALANCE = { designWidth: 1200, designHeight: 200, printArea: 'rect' as const };
const WALL = { designWidth: 1200, designHeight: 840, printArea: 'rect' as const };
const HALF = { designWidth: 1200, designHeight: 360, printArea: 'rect' as const };
const always = () => true;

const sides: { side: WallSide; label: string }[] = [
  { side: 'front', label: 'Front' },
  { side: 'right', label: 'Right' },
  { side: 'back', label: 'Back' },
  { side: 'left', label: 'Left' },
];

const sections: SectionDefinition[] = [
  ...sides.map<SectionDefinition>(({ side, label }) => ({
    id: `roof-${side}`,
    label: `Roof – ${label} panel`,
    shortLabel: `${label} roof`,
    group: 'Roof',
    side,
    ...ROOF,
    meshIds: [`fabric:roof:${side}`],
    geometrySource: 'model',
    defaultBackground: '#f2a72d',
    isActive: always,
  })),
  ...sides.map<SectionDefinition>(({ side, label }) => ({
    id: `valance-${side}`,
    label: `Valance – ${label}`,
    shortLabel: `${label} valance`,
    group: 'Valances',
    side,
    ...VALANCE,
    meshIds: [`fabric:valance:${side}`],
    geometrySource: 'model',
    defaultBackground: '#1d2433',
    isActive: always,
  })),
  ...(['back', 'left', 'right'] as WallSide[]).map<SectionDefinition>((side) => ({
    id: `wall-${side}`,
    label: `Side wall – ${side[0].toUpperCase()}${side.slice(1)}`,
    shortLabel: `${side[0].toUpperCase()}${side.slice(1)} wall`,
    group: 'Side walls',
    side,
    ...WALL,
    meshIds: [`proc:wall:${side}:outer`, `proc:wall:${side}:inner`],
    geometrySource: 'procedural',
    defaultBackground: '#ffffff',
    isActive: (o) => fullWallSides(o).includes(side),
  })),
  ...[1, 2].map<SectionDefinition>((n) => ({
    id: `halfwall-${n}`,
    label: `Half wall ${n}`,
    shortLabel: `Half wall ${n}`,
    group: 'Half walls',
    side: 'front',
    ...HALF,
    meshIds: [`proc:halfwall:${n}:outer`, `proc:halfwall:${n}:inner`],
    geometrySource: 'procedural',
    defaultBackground: '#ffffff',
    isActive: hasHalfWalls,
  })),
];

/**
 * MOCK Shopify variant ids. A real store would model the three option groups as Shopify product
 * options (3 × 5 × 3 = 45 variants, under Shopify's variant limit) and these ids would be read
 * from the Storefront API / product JSON rather than generated.
 */
const MOCK_PRODUCT_NUMERIC_ID = 8800000000001;
function mockVariantNumericId(opts: Opts): number {
  const s = Object.values(SIZE).indexOf(opts.size as never);
  const w = Object.values(SIDE_WALLS).indexOf(opts.sideWalls as never);
  const h = Object.values(HALF_WALLS).indexOf(opts.halfWalls as never);
  return 45000000000000 + Math.max(s, 0) * 100 + Math.max(w, 0) * 10 + Math.max(h, 0);
}

export const canopy10x10: ProductDefinition = {
  productId: `gid://shopify/Product/${MOCK_PRODUCT_NUMERIC_ID}`,
  productName: '10x10 Custom Logo Canopy Tent',
  handle: '10x10-custom-canopy-tent',
  currency: 'USD',
  optionGroups: [
    {
      id: 'size',
      label: 'Size',
      defaultValue: SIZE.FRAME,
      values: [
        { id: SIZE.FRAME, label: '10x10 Canopy with Frame' },
        { id: SIZE.CANOPY_ONLY, label: '10x10 Canopy Only (No Frame)' },
        { id: SIZE.LIGHT_UP, label: '10x10 Canopy with Light Up Frame' },
      ],
    },
    {
      id: 'sideWalls',
      label: 'Side Walls',
      defaultValue: SIDE_WALLS.NONE,
      values: [
        { id: SIDE_WALLS.NONE, label: 'None' },
        { id: SIDE_WALLS.ONE_SINGLE, label: 'One 10ft Side Wall – Single Sided Print' },
        { id: SIDE_WALLS.THREE_SINGLE, label: 'Three 10ft Side Walls – Single Sided Print' },
        { id: SIDE_WALLS.ONE_DOUBLE, label: 'One 10ft Side Wall – Double Sided Print' },
        { id: SIDE_WALLS.THREE_DOUBLE, label: 'Three 10ft Side Walls – Double Sided Print' },
      ],
    },
    {
      id: 'halfWalls',
      label: 'Half Walls',
      defaultValue: HALF_WALLS.NONE,
      values: [
        { id: HALF_WALLS.NONE, label: 'None' },
        { id: HALF_WALLS.SINGLE, label: 'Half Walls (Set of 2) – Single Sided Print' },
        { id: HALF_WALLS.DOUBLE, label: 'Half Walls (Set of 2) – Double Sided Print' },
      ],
    },
  ],
  sections,
  modelAssets: [
    { id: 'tent_8x8', label: 'Tent 8×8 (supplied GLB)', url: '/models/tent_8x8.glb', note: 'Default. Scaled to a 10ft footprint.' },
    { id: 'tent_6_5x6_5', label: 'Tent 6.5×6.5 (supplied GLB)', url: '/models/tent_6_5x6_5.glb', note: 'Scaled to a 10ft footprint.' },
    { id: 'tent_5x5', label: 'Tent 5×5 (supplied GLB)', url: '/models/tent_5x5.glb', note: 'Scaled to a 10ft footprint.' },
  ],
  defaultModelAssetId: 'tent_8x8',
  footprintMeters: 3.048,
  resolveVariantId: (opts) => `gid://shopify/ProductVariant/${mockVariantNumericId(opts)}`,
};

export function numericIdFromGid(gid: string): number {
  return Number(gid.split('/').pop());
}

/** Maps selected options → what the 3D scene shows (frame mode, LEDs, procedural wall panels). */
export function deriveSceneVisibility(opts: Opts): {
  frame: 'solid' | 'ghost';
  led: boolean;
  panels: Record<string, { side: WallSide; doubleSided: boolean } | null>;
} {
  const walls = fullWallSides(opts);
  const [h1, h2] = halfWallPlacement(opts);
  const wallsDouble = isDoubleSidedWalls(opts);
  const halfDouble = isDoubleSidedHalfWalls(opts);
  return {
    frame: opts.size === SIZE.CANOPY_ONLY ? 'ghost' : 'solid',
    led: opts.size === SIZE.LIGHT_UP,
    panels: {
      'wall-back': walls.includes('back') ? { side: 'back', doubleSided: wallsDouble } : null,
      'wall-left': walls.includes('left') ? { side: 'left', doubleSided: wallsDouble } : null,
      'wall-right': walls.includes('right') ? { side: 'right', doubleSided: wallsDouble } : null,
      'halfwall-1': h1 ? { side: h1, doubleSided: halfDouble } : null,
      'halfwall-2': h2 ? { side: h2, doubleSided: halfDouble } : null,
    },
  };
}

/** Human-readable notes about what is approximated in the preview for the current options. */
export function previewNotes(opts: Opts): string[] {
  const notes: string[] = [];
  if (opts.size === SIZE.CANOPY_ONLY) notes.push('Canopy only: frame shown as a faint outline for reference – it is not included.');
  if (opts.size === SIZE.LIGHT_UP) notes.push('Light-up frame: LED strips are procedural (not in the supplied model). Toggle night preview to see them.');
  if (fullWallSides(opts).length) notes.push('Side walls are procedural panels (not in the supplied model).');
  if (hasHalfWalls(opts)) {
    notes.push('Half walls are procedural panels (not in the supplied model).');
    const [h1, h2] = halfWallPlacement(opts);
    if (!h1 || !h2) notes.push('Not enough free sides to show both half walls; the hidden one is still configured and priced.');
  }
  return notes;
}
