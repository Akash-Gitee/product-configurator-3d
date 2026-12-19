import { describe, expect, it } from 'vitest';
import { canopy10x10, deriveSceneVisibility, halfWallPlacement } from '../../src/config/products/canopy10x10';
import { activeSections, createConfiguration } from '../../src/state/configFactory';
import { configReducer, type HistoryState } from '../../src/state/configReducer';
import { ConfigurationParseError, configurationReference, deserializeConfiguration, serializeConfiguration } from '../../src/state/serialization';
import type { TextDesignObject } from '../../src/types/configuration';

const text = (id: string, content = 'HELLO'): TextDesignObject => ({
  id, type: 'text', content, fontFamily: 'Arial', fontSize: 80, fontWeight: 700, fontStyle: 'normal', color: '#ffffff',
  textAlign: 'center', strokeColor: null, strokeWidth: 0, positionX: 600, positionY: 500, width: 300, height: 96,
  rotation: 0, scale: 1, zIndex: 0, opacity: 1,
});

const reducer = configReducer(canopy10x10);
const init = (): HistoryState => ({ past: [], present: createConfiguration(canopy10x10), future: [] });

describe('configuration model', () => {
  it('creates one independent section per product section with stable ids', () => {
    const c = createConfiguration(canopy10x10);
    expect(Object.keys(c.sections)).toHaveLength(13);
    expect(c.sections['roof-front'].meshIds).toEqual(['fabric:roof:front']);
    expect(c.sections['roof-front'].designWidth).toBe(1200);
    expect(c.variant).toMatch(/^gid:\/\/shopify\/ProductVariant\/\d+$/);
  });

  it('updates only the targeted section (structural sharing)', () => {
    let s = init();
    const before = s.present.sections;
    s = reducer(s, { type: 'ADD_OBJECT', sectionId: 'roof-front', object: text('a') });
    s = reducer(s, { type: 'SET_BACKGROUND', sectionId: 'roof-front', color: '#ff0000' });
    expect(s.present.sections['roof-front'].objects).toHaveLength(1);
    expect(s.present.sections['roof-front'].backgroundColor).toBe('#ff0000');
    expect(s.present.sections['roof-back']).toBe(before['roof-back']); // untouched → same object
    expect(s.present.sections['roof-back'].objects).toHaveLength(0);
  });

  it('supports undo/redo and transient gestures', () => {
    let s = init();
    s = reducer(s, { type: 'ADD_OBJECT', sectionId: 'roof-front', object: text('a') });
    s = reducer(s, { type: 'CHECKPOINT' });
    for (let x = 0; x < 5; x++) s = reducer(s, { type: 'UPDATE_OBJECT', sectionId: 'roof-front', objectId: 'a', patch: { positionX: 600 + x * 10 }, transient: true });
    expect(s.present.sections['roof-front'].objects[0].positionX).toBe(640);
    s = reducer(s, { type: 'UNDO' });
    expect(s.present.sections['roof-front'].objects[0].positionX).toBe(600); // whole drag undone at once
    s = reducer(s, { type: 'REDO' });
    expect(s.present.sections['roof-front'].objects[0].positionX).toBe(640);
  });

  it('changing options re-resolves the variant and active sections', () => {
    let s = init();
    const v0 = s.present.variant;
    s = reducer(s, { type: 'SET_OPTION', groupId: 'sideWalls', valueId: 'three-single' });
    expect(s.present.variant).not.toBe(v0);
    expect(activeSections(canopy10x10, s.present).map((d) => d.id)).toEqual(expect.arrayContaining(['wall-back', 'wall-left', 'wall-right']));
    s = reducer(s, { type: 'SET_OPTION', groupId: 'sideWalls', valueId: 'bogus' });
    expect(s.present.selectedOptions.sideWalls).toBe('three-single');
  });

  it('serialises and restores losslessly, pruning unused assets', () => {
    let s = init();
    s = reducer(s, {
      type: 'ADD_OBJECT', sectionId: 'valance-front',
      object: { id: 'img1', type: 'image', assetReference: 'asset_1', content: 'logo.png', positionX: 100, positionY: 100, width: 50, height: 50, rotation: 15, scale: 2, zIndex: 0, opacity: 1 },
      asset: { id: 'asset_1', fileName: 'logo.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAAA', width: 10, height: 10, sizeBytes: 4 },
    });
    s = reducer(s, { type: 'ADD_OBJECT', sectionId: 'roof-left', object: text('t', 'LEFT') });
    const withOrphan = { ...s.present, assets: { ...s.present.assets, orphan: { ...s.present.assets.asset_1, id: 'orphan' } } };
    const json = serializeConfiguration(withOrphan);
    expect(json).not.toContain('orphan');
    const restored = deserializeConfiguration(json, canopy10x10);
    expect(restored.sections).toEqual(s.present.sections);
    expect(restored.selectedOptions).toEqual(s.present.selectedOptions);
    expect(configurationReference(restored)).toBe(configurationReference(s.present));
  });

  it('rejects foreign or broken files', () => {
    expect(() => deserializeConfiguration('{', canopy10x10)).toThrow(ConfigurationParseError);
    expect(() => deserializeConfiguration(JSON.stringify({ schemaVersion: 1, productId: 'x' }), canopy10x10)).toThrow(/different product/);
    const c = createConfiguration(canopy10x10);
    c.sections['roof-front'].objects.push({ id: 'i', type: 'image', assetReference: 'missing', content: 'x', positionX: 0, positionY: 0, width: 1, height: 1, rotation: 0, scale: 1, zIndex: 0, opacity: 1 });
    expect(() => deserializeConfiguration(JSON.stringify(c), canopy10x10)).toThrow(/Missing image asset/);
  });

  it('configuration reference changes when the design changes', () => {
    let s = init();
    const r1 = configurationReference(s.present);
    s = reducer(s, { type: 'SET_BACKGROUND', sectionId: 'roof-front', color: '#000000' });
    expect(configurationReference(s.present)).not.toBe(r1);
    expect(r1.startsWith(s.present.configId)).toBe(true);
  });

  it('maps options to scene visibility', () => {
    const o = { size: 'canopy-only', sideWalls: 'three-double', halfWalls: 'set2-single' };
    const v = deriveSceneVisibility(o);
    expect(v.frame).toBe('ghost');
    expect(v.panels['wall-left']).toEqual({ side: 'left', doubleSided: true });
    expect(halfWallPlacement(o)).toEqual(['front', null]);
    expect(halfWallPlacement({ ...o, sideWalls: 'one-single' })).toEqual(['left', 'right']);
  });
});
