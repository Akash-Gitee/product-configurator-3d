import type { AssetRecord } from '../../types/configuration';
import { uid } from '../../state/configFactory';

export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'] as const;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
/** Uploaded raster images are down-sampled to this longest edge to keep textures and payloads small. */
export const MAX_IMAGE_EDGE = 2048;

export class UploadValidationError extends Error {}

export function validateImageFile(file: File): void {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type))
    throw new UploadValidationError(`Unsupported file type "${file.type || 'unknown'}". Use PNG, JPG, WEBP or SVG.`);
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadValidationError(`File is ${(file.size / 1048576).toFixed(1)} MB – maximum is ${MAX_UPLOAD_BYTES / 1048576} MB.`);
  if (file.size === 0) throw new UploadValidationError('File is empty.');
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new UploadValidationError('Could not read the file.'));
    r.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new UploadValidationError('The file could not be decoded as an image.'));
    img.src = src;
  });
}

/**
 * Validates, decodes and normalises an uploaded image into an AssetRecord.
 * SVGs are rasterised to PNG so they render identically on canvas, in WebGL and in the PDF
 * (and no SVG markup is persisted or re-served).
 */
export async function processImageUpload(file: File): Promise<AssetRecord> {
  validateImageFile(file);
  const src = await readAsDataUrl(file);
  const img = await loadImage(src);
  let w = img.naturalWidth || 1024;
  let h = img.naturalHeight || 1024;
  if (w < 8 || h < 8) throw new UploadValidationError('Image is too small (minimum 8×8 px).');

  const isSvg = file.type === 'image/svg+xml';
  const needsResize = Math.max(w, h) > MAX_IMAGE_EDGE;
  let dataUrl = src;
  if (isSvg || needsResize) {
    const k = Math.min(1, MAX_IMAGE_EDGE / Math.max(w, h));
    if (isSvg && Math.max(w, h) < 1024) {
      // Vector art: rasterise at a comfortable resolution.
      const up = 1024 / Math.max(w, h);
      w *= up;
      h *= up;
    } else {
      w *= k;
      h *= k;
    }
    const c = document.createElement('canvas');
    c.width = Math.round(w);
    c.height = Math.round(h);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const outType = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    dataUrl = c.toDataURL(outType, 0.92);
  }
  return {
    id: uid('asset'),
    fileName: file.name.slice(0, 120),
    mimeType: isSvg ? 'image/png' : file.type,
    dataUrl,
    width: Math.round(w),
    height: Math.round(h),
    sizeBytes: file.size,
  };
}
