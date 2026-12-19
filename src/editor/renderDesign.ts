import type { AssetRecord, DesignObject, SectionConfiguration, TextDesignObject } from '../types/configuration';
import { getAssetImage } from '../services/assets/imageCache';

/**
 * THE single rasteriser for a section design. Used by:
 *   - the interactive 2D editor (with guides/selection drawn on top),
 *   - the per-section CanvasTexture applied to the 3D mesh,
 *   - the PDF design previews.
 * The caller sets up the context so that 1 unit = 1 logical design unit.
 */

export const LINE_HEIGHT = 1.2;

export function fontString(o: Pick<TextDesignObject, 'fontStyle' | 'fontWeight' | 'fontSize' | 'fontFamily'>): string {
  return `${o.fontStyle} ${o.fontWeight} ${o.fontSize}px ${o.fontFamily}`;
}

let measureCtx: CanvasRenderingContext2D | null = null;
/** Measures the un-scaled bounding box of a text object (logical units). */
export function measureText(o: Pick<TextDesignObject, 'content' | 'fontStyle' | 'fontWeight' | 'fontSize' | 'fontFamily'>): { width: number; height: number } {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  const ctx = measureCtx!;
  ctx.font = fontString(o);
  const lines = (o.content || ' ').split('\n');
  const width = Math.max(...lines.map((l) => ctx.measureText(l || ' ').width));
  return { width: Math.ceil(width + o.fontSize * 0.2), height: Math.ceil(lines.length * o.fontSize * LINE_HEIGHT) };
}

function drawText(ctx: CanvasRenderingContext2D, o: TextDesignObject) {
  ctx.font = fontString(o);
  ctx.textBaseline = 'middle';
  ctx.textAlign = o.textAlign;
  const lines = o.content.split('\n');
  const lh = o.fontSize * LINE_HEIGHT;
  const x = o.textAlign === 'left' ? -o.width / 2 + o.fontSize * 0.1 : o.textAlign === 'right' ? o.width / 2 - o.fontSize * 0.1 : 0;
  lines.forEach((line, i) => {
    const y = -((lines.length - 1) * lh) / 2 + i * lh;
    if (o.strokeColor && o.strokeWidth > 0) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = o.strokeWidth * 2;
      ctx.strokeStyle = o.strokeColor;
      ctx.strokeText(line, x, y);
    }
    ctx.fillStyle = o.color;
    ctx.fillText(line, x, y);
  });
}

function drawImagePlaceholder(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.setLineDash([8, 6]);
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.setLineDash([]);
}

export function drawDesignObject(ctx: CanvasRenderingContext2D, o: DesignObject, assets: Record<string, AssetRecord>) {
  ctx.save();
  ctx.translate(o.positionX, o.positionY);
  ctx.rotate((o.rotation * Math.PI) / 180);
  ctx.scale(o.scale * (o.scaleX ?? 1), o.scale * (o.scaleY ?? 1));
  ctx.globalAlpha = o.opacity;
  if (o.type === 'text') drawText(ctx, o);
  else {
    const img = getAssetImage(assets[o.assetReference]);
    if (img) ctx.drawImage(img, -o.width / 2, -o.height / 2, o.width, o.height);
    else drawImagePlaceholder(ctx, o.width, o.height);
  }
  ctx.restore();
}

export function sortedObjects(section: SectionConfiguration): DesignObject[] {
  return [...section.objects].sort((a, b) => a.zIndex - b.zIndex);
}

/** Paints background + objects into a context already scaled to logical units. */
export function renderSectionDesign(ctx: CanvasRenderingContext2D, section: SectionConfiguration, assets: Record<string, AssetRecord>) {
  ctx.save();
  ctx.fillStyle = section.backgroundColor;
  ctx.fillRect(0, 0, section.designWidth, section.designHeight);
  ctx.beginPath();
  ctx.rect(0, 0, section.designWidth, section.designHeight);
  ctx.clip();
  for (const o of sortedObjects(section)) drawDesignObject(ctx, o, assets);
  ctx.restore();
}

/** Renders a section to a new standalone canvas at the given pixel width (PDF / thumbnails). */
export function renderSectionToCanvas(section: SectionConfiguration, assets: Record<string, AssetRecord>, pixelWidth: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const k = pixelWidth / section.designWidth;
  c.width = Math.round(section.designWidth * k);
  c.height = Math.round(section.designHeight * k);
  const ctx = c.getContext('2d')!;
  ctx.scale(k, k);
  renderSectionDesign(ctx, section, assets);
  return c;
}

/** Print-area outline in logical units (drawn as an editor guide, and as a PDF overlay). */
export function printAreaPath(ctx: CanvasRenderingContext2D, shape: 'rect' | 'roof-triangle', w: number, h: number, newPath = true) {
  if (newPath) ctx.beginPath();
  if (shape === 'roof-triangle') {
    ctx.moveTo(0, h);
    ctx.lineTo(w / 2, 0);
    ctx.lineTo(w, h);
    ctx.closePath();
  } else ctx.rect(0, 0, w, h);
}
