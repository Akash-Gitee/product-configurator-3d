import fs from 'node:fs';

/** Minimal GLB reader for tests: returns the non-indexed positions of a mesh primitive by material name. */
export function readPrimitivePositions(file: string, materialName: string): { positions: Float32Array; uvs: Float32Array } {
  const b = fs.readFileSync(file);
  const jsonLen = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jsonLen).toString());
  const binStart = 20 + jsonLen + 8;
  const mi = j.materials.findIndex((m: { name: string }) => m.name === materialName);
  let prim: { attributes: Record<string, number>; indices: number } | undefined;
  for (const m of j.meshes) for (const p of m.primitives) if (p.material === mi) prim = p;
  if (!prim) throw new Error(`no primitive with material ${materialName}`);
  const read = (ai: number) => {
    const a = j.accessors[ai];
    const bv = j.bufferViews[a.bufferView];
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type as string]!;
    const csize = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType as number]!;
    const stride = bv.byteStride || n * csize;
    const base = binStart + (bv.byteOffset || 0) + (a.byteOffset || 0);
    const out: number[][] = [];
    for (let k = 0; k < a.count; k++) {
      const row: number[] = [];
      for (let c = 0; c < n; c++) {
        const o = base + k * stride + c * csize;
        row.push(a.componentType === 5126 ? b.readFloatLE(o) : a.componentType === 5125 ? b.readUInt32LE(o) : a.componentType === 5123 ? b.readUInt16LE(o) : b.readUInt8(o));
      }
      out.push(row);
    }
    return out;
  };
  const P = read(prim.attributes.POSITION);
  const UV = read(prim.attributes.TEXCOORD_0);
  const I = read(prim.indices).map((r) => r[0]);
  const positions = new Float32Array(I.length * 3);
  const uvs = new Float32Array(I.length * 2);
  I.forEach((idx, k) => {
    positions.set(P[idx], k * 3);
    uvs.set(UV[idx], k * 2);
  });
  return { positions, uvs };
}
