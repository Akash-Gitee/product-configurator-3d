import type { AssetRecord, ImageDesignObject, SectionConfiguration, TextDesignObject } from '../types/configuration';
import type { PrintAreaShape } from '../config/productTypes';
import { uid } from '../state/configFactory';
import { measureText } from './renderDesign';
import { contrastColor } from './editorGeometry';

export const FONT_FAMILIES = ['Arial', 'Helvetica', 'Georgia', 'Impact', 'Verdana', 'Trebuchet MS', 'Times New Roman', 'Courier New'];

/** A good default placement: visual centre of the printable area. */
function defaultCenter(section: SectionConfiguration, area: PrintAreaShape) {
  return { x: section.designWidth / 2, y: area === 'roof-triangle' ? section.designHeight * 0.66 : section.designHeight / 2 };
}

export function createTextObject(section: SectionConfiguration, area: PrintAreaShape, content = 'YOUR LOGO TEXT'): TextDesignObject {
  const fontSize = Math.round(Math.min(section.designHeight * (area === 'roof-triangle' ? 0.12 : 0.42), section.designWidth * 0.08));
  const base = { content, fontFamily: 'Arial', fontSize, fontWeight: 700 as const, fontStyle: 'normal' as const };
  const size = measureText(base);
  const c = defaultCenter(section, area);
  return {
    id: uid('txt'),
    type: 'text',
    ...base,
    color: contrastColor(section.backgroundColor),
    textAlign: 'center',
    strokeColor: null,
    strokeWidth: 0,
    positionX: c.x,
    positionY: c.y,
    width: size.width,
    height: size.height,
    rotation: 0,
    scale: 1,
    zIndex: section.objects.length,
    opacity: 1,
  };
}

export function createImageObject(section: SectionConfiguration, area: PrintAreaShape, asset: AssetRecord): ImageDesignObject {
  const maxW = section.designWidth * (area === 'roof-triangle' ? 0.4 : 0.5);
  const maxH = section.designHeight * (area === 'roof-triangle' ? 0.45 : 0.8);
  const k = Math.min(maxW / asset.width, maxH / asset.height);
  const c = defaultCenter(section, area);
  return {
    id: uid('img'),
    type: 'image',
    assetReference: asset.id,
    content: asset.fileName,
    positionX: c.x,
    positionY: c.y,
    width: Math.round(asset.width * k),
    height: Math.round(asset.height * k),
    rotation: 0,
    scale: 1,
    zIndex: section.objects.length,
    opacity: 1,
  };
}

/** Recomputes a text object's box after its content/font changed. */
export function remeasureText(o: TextDesignObject, patch: Partial<TextDesignObject>): Partial<TextDesignObject> {
  const next = { ...o, ...patch };
  const size = measureText(next);
  return { ...patch, width: size.width, height: size.height };
}
