import * as THREE from 'three';
import type { AssetRecord, SectionConfiguration } from '../types/configuration';
import { renderSectionDesign } from '../editor/renderDesign';

/** Longest edge of a section texture in pixels. Sections keep their logical aspect ratio. */
export const TEXTURE_MAX_EDGE = 1024;

interface Entry {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  scale: number;
  last: SectionConfiguration | null;
  lastAssetVersion: number;
}

/**
 * Owns one HTMLCanvasElement + one THREE.CanvasTexture per section. The texture object is created
 * once and re-used: an update re-paints the canvas and flags `needsUpdate`, so nothing is
 * re-allocated on the GPU (no texture churn while dragging objects).
 */
export class SectionTextureManager {
  private entries = new Map<string, Entry>();
  constructor(private maxAnisotropy: number) {}

  getTexture(sectionId: string, designWidth: number, designHeight: number): THREE.CanvasTexture {
    return this.ensure(sectionId, designWidth, designHeight).texture;
  }

  private ensure(sectionId: string, designWidth: number, designHeight: number): Entry {
    let e = this.entries.get(sectionId);
    if (e) return e;
    const scale = TEXTURE_MAX_EDGE / Math.max(designWidth, designHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(designWidth * scale);
    canvas.height = Math.round(designHeight * scale);
    const ctx = canvas.getContext('2d')!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, this.maxAnisotropy);
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.name = `section:${sectionId}`;
    e = { canvas, ctx, texture, scale, last: null, lastAssetVersion: -1 };
    this.entries.set(sectionId, e);
    return e;
  }

  /** Re-paints a section only if its configuration object (or loaded assets) changed. Returns true if repainted. */
  update(section: SectionConfiguration, assets: Record<string, AssetRecord>, assetVersion: number): boolean {
    const e = this.ensure(section.sectionId, section.designWidth, section.designHeight);
    const hasImages = section.objects.some((o) => o.type === 'image');
    if (e.last === section && (!hasImages || e.lastAssetVersion === assetVersion)) return false;
    e.ctx.setTransform(e.scale, 0, 0, e.scale, 0, 0);
    renderSectionDesign(e.ctx, section, assets);
    e.texture.needsUpdate = true;
    e.last = section;
    e.lastAssetVersion = assetVersion;
    return true;
  }

  dispose() {
    for (const e of this.entries.values()) {
      e.texture.dispose();
      e.canvas.width = e.canvas.height = 0;
    }
    this.entries.clear();
  }
}
