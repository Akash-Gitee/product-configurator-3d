import type { AssetRecord } from '../../types/configuration';

/**
 * Decoded-image cache shared by the 2D editor, the 3D texture renderer and the PDF generator.
 * Listeners are notified when an image finishes decoding so canvases can redraw.
 */
const cache = new Map<string, HTMLImageElement>();
const listeners = new Set<() => void>();
let version = 0;

export function getAssetImage(asset: AssetRecord | undefined): HTMLImageElement | null {
  if (!asset) return null;
  let img = cache.get(asset.id);
  if (!img) {
    img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      version++;
      listeners.forEach((l) => l());
    };
    img.src = asset.dataUrl;
    cache.set(asset.id, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function subscribeAssetLoads(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const getAssetVersion = () => version;

/** Resolves once every given asset is decoded (used before PDF capture). */
export function preloadAssets(assets: AssetRecord[]): Promise<void> {
  return Promise.all(
    assets.map(
      (a) =>
        new Promise<void>((resolve) => {
          if (getAssetImage(a)) return resolve();
          const img = cache.get(a.id)!;
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        }),
    ),
  ).then(() => undefined);
}
