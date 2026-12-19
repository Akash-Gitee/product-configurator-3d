import { describe, expect, it } from 'vitest';
import { classifyFabric } from '../../src/three/fabricClassifier';
import { readPrimitivePositions } from './glbReader';

const MODELS = ['public/models/tent_8x8.glb', 'public/models/tent_6_5x6_5.glb', 'public/models/tent_5x5.glb'];
const SIDES = ['front', 'right', 'back', 'left'];

describe.each(MODELS)('fabric section mapping: %s', (file) => {
  const { positions } = readPrimitivePositions(file, 'fabric_Mat');
  const result = classifyFabric(positions);

  it('produces 4 roof panels and 4 valances', () => {
    console.log(file, JSON.stringify(Object.fromEntries(Object.entries(result.stats).map(([k, v]) => [k, `${v.triangles} tris / ${v.area.toFixed(3)}`])), null, 1));
    for (const s of SIDES) {
      expect(result.stats[`fabric:roof:${s}`]?.triangles).toBeGreaterThan(10);
      expect(result.stats[`fabric:valance:${s}`]?.triangles).toBeGreaterThan(4);
    }
  });

  it('roof panels have similar areas (symmetric split)', () => {
    const areas = SIDES.map((s) => result.stats[`fabric:roof:${s}`].area);
    const mean = areas.reduce((a, b) => a + b) / 4;
    for (const a of areas) expect(Math.abs(a - mean) / mean).toBeLessThan(0.15);
  });

  it('generated UVs are inside [0,1] and roof apex maps to the top centre', () => {
    for (const v of result.uvs) expect(v >= 0 && v <= 1).toBe(true);
    // the highest roof vertex of the front panel should map close to (0.5, 1)
    let best = { y: -Infinity, u: 0, v: 0 };
    result.triangleParts.forEach((p, t) => {
      if (p !== 'fabric:roof:front') return;
      for (let k = 0; k < 3; k++) {
        const y = positions[(t * 3 + k) * 3 + 1];
        if (y > best.y) best = { y, u: result.uvs[(t * 3 + k) * 2], v: result.uvs[(t * 3 + k) * 2 + 1] };
      }
    });
    expect(best.v).toBeGreaterThan(0.85);
    expect(Math.abs(best.u - 0.5)).toBeLessThan(0.15);
  });
});
