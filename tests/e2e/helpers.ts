import { expect, type Page } from '@playwright/test';
import zlib from 'node:zlib';
import fs from 'node:fs';
import type { ProductConfiguration } from '../../src/types/configuration';

export const SHOTS = 'test-artifacts/screens';

export async function gotoReady(page: Page, path = '/') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(path);
  await expect(page.getByTestId('viewer-stage')).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
  await expect(page.getByTestId('price-total')).not.toHaveText('—');
  return errors;
}

/** Reads the live in-memory configuration (exposed in dev/debug builds). */
export async function savedConfig(page: Page): Promise<ProductConfiguration> {
  await page.waitForTimeout(150);
  return page.evaluate(() => JSON.parse(JSON.stringify((window as unknown as { __canopyConfig: unknown }).__canopyConfig)));
}

/** Reads the autosaved configuration from localStorage once it has settled. */
export async function persistedConfig(page: Page): Promise<ProductConfiguration> {
  await page.waitForTimeout(1500);
  return page.evaluate(() => JSON.parse(localStorage.getItem('canopy-configurator:v1')!));
}

type Sample = { rgb: [number, number, number]; x: number; y: number } | null;
export async function sampleSection(page: Page, sectionId: string): Promise<Sample> {
  return page.evaluate((id) => (window as unknown as { __canopyScene: { debugSampleSection: (s: string) => Sample } }).__canopyScene.debugSampleSection(id), sectionId);
}

export async function capture3d(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { __canopyScene: { capture: (w: number, h: number) => string } }).__canopyScene.capture(400, 300));
}

export async function selectSection(page: Page, id: string) {
  await page.locator(`[data-testid="section-${id}"]:visible`).first().click();
  await expect(page.getByTestId('editor-section-title')).toBeVisible();
  await page.waitForTimeout(1300); // camera focus (650 ms) + highlight pulse (1100 ms)
}

/** Logical design coordinate → page coordinate on the editor canvas. */
export async function canvasPoint(page: Page, x: number, y: number) {
  const c = page.getByTestId('design-canvas');
  const box = (await c.boundingBox())!;
  const W = Number(await c.getAttribute('data-design-width'));
  const H = Number(await c.getAttribute('data-design-height'));
  return { x: box.x + (x / W) * box.width, y: box.y + (y / H) * box.height, k: box.width / W };
}

export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
  await page.mouse.up();
}

/** Extracts the text drawn in a jsPDF file (inflating compressed content streams). */
export function pdfText(file: string): string {
  const buf = fs.readFileSync(file);
  let out = '';
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(buf.toString('latin1')))) {
    const start = m.index + m[0].length;
    const end = buf.indexOf('endstream', start);
    const chunk = buf.subarray(start, end);
    try {
      out += zlib.inflateSync(chunk).toString('latin1');
    } catch {
      out += chunk.toString('latin1');
    }
  }
  // Collect (text) operands of Tj operators.
  return [...out.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((x) => x[1].replace(/\\(.)/g, '$1')).join('\n');
}
