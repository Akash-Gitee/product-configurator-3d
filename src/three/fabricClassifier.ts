/**
 * Mesh-mapping strategy for the supplied canopy GLBs.
 *
 * Findings from inspecting the three supplied models (Tent_5_5 / Tent 6.5_6.5 / Tent_8_8):
 *   - Every model has ONE node "fabric" whose outer primitive uses material "fabric_Mat".
 *     Roof panels and valances are NOT separate meshes and share ONE UV atlas whose layout
 *     differs between the three models (top-down projection with baked seams).
 *   - Applying one canvas to that atlas would print a single design across all surfaces.
 *
 * Strategy: classify each triangle of the fabric primitive geometrically and split it into
 * logical sub-meshes (4 roof panels split along the hip diagonals, 4 valances, apex trim). Each
 * sub-mesh gets freshly generated, section-local UVs (uv channel 0) that map 1:1 onto its 2D
 * design canvas. The original atlas UVs are preserved in channel 1 so the model's fabric
 * normal map keeps working.
 *
 * Conventions (model space, Y up, +Z = front of the tent):
 *   side   outward dir d   "right" axis seen from outside (r)
 *   front  (0,0,+1)        (+1,0,0)
 *   right  (+1,0,0)        (0,0,-1)
 *   back   (0,0,-1)        (-1,0,0)
 *   left   (-1,0,0)        (0,0,+1)
 * Roof UV:     u = 0.5 + s/(2R), v = 1 - depth/R   → base edge along the canvas bottom, apex at top centre.
 * Valance UV:  u = 0.5 + s/(2R), v = (y - yMin)/(yMax - yMin)
 */

export type Side = 'front' | 'right' | 'back' | 'left';
export type FabricPart = `fabric:roof:${Side}` | `fabric:valance:${Side}` | 'fabric:apex';

export const SIDE_AXES: Record<Side, { d: [number, number]; r: [number, number] }> = {
  // [x, z] components
  front: { d: [0, 1], r: [1, 0] },
  right: { d: [1, 0], r: [0, -1] },
  back: { d: [0, -1], r: [-1, 0] },
  left: { d: [-1, 0], r: [0, 1] },
};

export interface ClassifiedFabric {
  /** part id per triangle */
  triangleParts: FabricPart[];
  /** generated uv (2 floats per vertex, non-indexed vertex order) */
  uvs: Float32Array;
  centerX: number;
  centerZ: number;
  halfExtent: number;
  stats: Record<string, { triangles: number; area: number }>;
}

/**
 * @param positions non-indexed triangle soup (9 floats per triangle)
 */
export function classifyFabric(positions: ArrayLike<number>): ClassifiedFabric {
  const triCount = Math.floor(positions.length / 9);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < triCount * 3; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const R = Math.max(maxX - minX, maxZ - minZ) / 2;
  const height = maxY - minY;

  const sideOf = (x: number, z: number): Side => (Math.abs(x) > Math.abs(z) ? (x > 0 ? 'right' : 'left') : z > 0 ? 'front' : 'back');

  // Pass 1: find the valance band (near-vertical triangles at the perimeter) to get its top.
  const tri = (t: number, v: number, c: number) => positions[t * 9 + v * 3 + c];
  const info: { cxr: number; czr: number; cy: number; ny: number; area: number; radial: number }[] = new Array(triCount);
  let valanceTop = -Infinity;
  for (let t = 0; t < triCount; t++) {
    const ax = tri(t, 0, 0), ay = tri(t, 0, 1), az = tri(t, 0, 2);
    const ux = tri(t, 1, 0) - ax, uy = tri(t, 1, 1) - ay, uz = tri(t, 1, 2) - az;
    const vx = tri(t, 2, 0) - ax, vy = tri(t, 2, 1) - ay, vz = tri(t, 2, 2) - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const cxr = (ax + tri(t, 1, 0) + tri(t, 2, 0)) / 3 - cx;
    const czr = (az + tri(t, 1, 2) + tri(t, 2, 2)) / 3 - cz;
    const cy = (ay + tri(t, 1, 1) + tri(t, 2, 1)) / 3;
    const radial = Math.max(Math.abs(cxr), Math.abs(czr));
    info[t] = { cxr, czr, cy, ny: Math.abs(ny / len), area: len / 2, radial };
    if (radial > 0.86 * R && Math.abs(ny / len) < 0.4 && cy < minY + height * 0.6) valanceTop = Math.max(valanceTop, cy);
  }
  if (!Number.isFinite(valanceTop)) valanceTop = minY + height * 0.3;
  const lipLimit = minY + (valanceTop - minY) * 0.6;

  // Pass 2: assign parts.
  const triangleParts: FabricPart[] = new Array(triCount);
  const stats: ClassifiedFabric['stats'] = {};
  for (let t = 0; t < triCount; t++) {
    const { cxr, czr, cy, ny, area, radial } = info[t];
    const side = sideOf(cxr, czr);
    let part: FabricPart;
    if (radial < 0.06 * R && cy > maxY - height * 0.2 && ny < 0.5) part = 'fabric:apex';
    else if (radial > 0.86 * R && ((ny < 0.4 && cy <= valanceTop + 1e-6) || cy < lipLimit)) part = `fabric:valance:${side}`;
    else part = `fabric:roof:${side}`;
    triangleParts[t] = part;
    const s = (stats[part] ??= { triangles: 0, area: 0 });
    s.triangles++;
    s.area += area;
  }

  // Per-part extents for UV normalisation.
  const ext: Record<string, { sMax: number; depthMax: number; yMin: number; yMax: number }> = {};
  for (let t = 0; t < triCount; t++) {
    const part = triangleParts[t];
    if (part === 'fabric:apex') continue;
    const side = part.split(':')[2] as Side;
    const { d, r } = SIDE_AXES[side];
    const e = (ext[part] ??= { sMax: 0, depthMax: 0, yMin: Infinity, yMax: -Infinity });
    for (let v = 0; v < 3; v++) {
      const x = tri(t, v, 0) - cx, y = tri(t, v, 1), z = tri(t, v, 2) - cz;
      e.sMax = Math.max(e.sMax, Math.abs(x * r[0] + z * r[1]));
      e.depthMax = Math.max(e.depthMax, x * d[0] + z * d[1]);
      e.yMin = Math.min(e.yMin, y);
      e.yMax = Math.max(e.yMax, y);
    }
  }

  const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
  const uvs = new Float32Array(triCount * 6);
  for (let t = 0; t < triCount; t++) {
    const part = triangleParts[t];
    if (part === 'fabric:apex') continue; // uv stays 0
    const [, kind, sideStr] = part.split(':');
    const side = sideStr as Side;
    const { d, r } = SIDE_AXES[side];
    const e = ext[part];
    for (let v = 0; v < 3; v++) {
      const x = tri(t, v, 0) - cx, y = tri(t, v, 1), z = tri(t, v, 2) - cz;
      const s = x * r[0] + z * r[1];
      let u: number, w: number;
      if (kind === 'roof') {
        const Rr = Math.max(e.depthMax, e.sMax, 1e-6);
        const depth = x * d[0] + z * d[1];
        u = 0.5 + s / (2 * Rr);
        w = 1 - depth / Rr;
      } else {
        u = 0.5 + s / (2 * Math.max(e.sMax, 1e-6));
        w = (y - e.yMin) / Math.max(e.yMax - e.yMin, 1e-6);
      }
      uvs[(t * 3 + v) * 2] = clamp01(u);
      uvs[(t * 3 + v) * 2 + 1] = clamp01(w);
    }
  }

  return { triangleParts, uvs, centerX: cx, centerZ: cz, halfExtent: R, stats };
}
