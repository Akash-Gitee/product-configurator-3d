import * as THREE from 'three';
import type { Side } from './fabricClassifier';

/**
 * PROCEDURAL GEOMETRY – side walls, half walls and LED light strips are NOT present in the supplied
 * GLB files. They are generated here from the measured frame dimensions so the corresponding
 * product options and their print sections can be previewed. They are flagged in the UI.
 */

/** Rotation about Y that makes a +Z-facing plane face outward on the given side. */
export const SIDE_ROTATION: Record<Side, number> = { front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 };

export interface FrameMetrics {
  /** half of the frame footprint (metres) */
  half: number;
  /** y of the bottom edge of the valances = top of hanging walls */
  wallTop: number;
}

/**
 * A vertical panel with UVs mapped so u runs left→right as seen from OUTSIDE the tent.
 * `mirrored` produces u = 1-u, used for the inner face of double-sided prints so the
 * inside print reads correctly from inside the tent.
 */
export function createPanelGeometry(width: number, height: number, mirrored: boolean): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, height, 1, 1);
  if (mirrored) {
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    uv.needsUpdate = true;
  }
  return g;
}

export function placePanel(obj: THREE.Object3D, side: Side, metrics: FrameMetrics, height: number, inset = 0.01) {
  const d = metrics.half - inset;
  const pos: Record<Side, [number, number]> = { front: [0, d], right: [d, 0], back: [0, -d], left: [-d, 0] };
  obj.position.set(pos[side][0], height / 2, pos[side][1]);
  obj.rotation.set(0, SIDE_ROTATION[side], 0);
}

export function createLedStrips(metrics: FrameMetrics): THREE.Group {
  const group = new THREE.Group();
  group.name = 'proc:led-strips';
  const mat = new THREE.MeshBasicMaterial({ color: '#fff4d6', toneMapped: false });
  const t = 0.018;
  const d = metrics.half - 0.035;
  const y = metrics.wallTop - 0.05;
  const len = metrics.half * 2 - 0.07;
  const horiz = new THREE.BoxGeometry(len, t, t);
  for (const side of ['front', 'right', 'back', 'left'] as Side[]) {
    const m = new THREE.Mesh(horiz, mat);
    const p: Record<Side, [number, number]> = { front: [0, d], right: [d, 0], back: [0, -d], left: [-d, 0] };
    m.position.set(p[side][0], y, p[side][1]);
    m.rotation.y = side === 'left' || side === 'right' ? Math.PI / 2 : 0;
    group.add(m);
  }
  const vert = new THREE.BoxGeometry(t, metrics.wallTop - 0.2, t);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const m = new THREE.Mesh(vert, mat);
    m.position.set(sx * d, (metrics.wallTop - 0.2) / 2 + 0.1, sz * d);
    group.add(m);
  }
  const light = new THREE.PointLight('#ffe7b0', 6, metrics.half * 4, 1.5);
  light.position.set(0, metrics.wallTop - 0.15, 0);
  group.add(light);
  return group;
}
