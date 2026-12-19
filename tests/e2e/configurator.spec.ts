import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { SHOTS, capture3d, canvasPoint, drag, gotoReady, pdfText, persistedConfig, sampleSection, savedConfig, selectSection } from './helpers';

const isRed = (c: [number, number, number]) => c[0] > 120 && c[1] < 90 && c[2] < 100; // #C8102E-ish, excludes default orange
const isBlue = (c: [number, number, number]) => c[2] > c[0] + 40 && c[2] > c[1] + 10;

test.describe('Test 1 – product preview', () => {
  test('loads the GLB, maps every section to its own mesh/texture, camera controls and resizing work', async ({ page }) => {
    const errors = await gotoReady(page);
    const meshes = await page.evaluate(() => (window as any).__canopyScene.debugMeshes());
    for (const side of ['front', 'right', 'back', 'left']) {
      for (const kind of ['roof', 'valance']) {
        const m = meshes.find((x: any) => x.sectionId === `${kind}-${side}`);
        expect(m, `${kind}-${side} mesh`).toBeTruthy();
        expect(m.meshId).toBe(`fabric:${kind}:${side}`);
        expect(m.texture).toBe(`section:${kind}-${side}`); // own CanvasTexture, not shared
        expect(m.visible).toBe(true);
      }
    }
    const cam = () => page.evaluate(() => (window as any).__canopyScene.camera.position.toArray() as number[]);
    const before = await cam();
    const stage = (await page.getByTestId('viewer-stage').boundingBox())!;
    await drag(page, { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 }, { x: stage.x + stage.width / 2 + 200, y: stage.y + stage.height / 2 + 30 });
    await page.waitForTimeout(600);
    const rotated = await cam();
    expect(rotated).not.toEqual(before);
    const dist = (p: number[]) => Math.hypot(p[0], p[1] - 1.5, p[2]);
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(800);
    expect(dist(await cam())).toBeLessThan(dist(rotated));

    await page.setViewportSize({ width: 1100, height: 800 });
    await page.waitForTimeout(500);
    const canvasSize = await page.evaluate(() => {
      const c = document.querySelector('.viewer-canvas') as HTMLCanvasElement;
      const r = c.getBoundingClientRect();
      return { cw: c.clientWidth, w: r.width, aspect: (window as any).__canopyScene.camera.aspect, ratio: r.width / r.height };
    });
    expect(Math.abs(canvasSize.aspect - canvasSize.ratio)).toBeLessThan(0.01);
    await page.screenshot({ path: `${SHOTS}/01-preview.png` });
    expect(errors).toEqual([]);
  });
});

test.describe('Test 2 – independent section customisation', () => {
  test('a colour change reaches only the mapped 3D surface', async ({ page }) => {
    await gotoReady(page);
    await selectSection(page, 'roof-front');
    await page.getByRole('button', { name: 'Background #c8102e' }).click();
    await page.waitForTimeout(300);
    const front = await sampleSection(page, 'roof-front');
    expect(front, 'front roof visible').not.toBeNull();
    expect(isRed(front!.rgb), `front roof rendered red, got ${front!.rgb}`).toBe(true);

    await selectSection(page, 'roof-right');
    // The right roof must still have its own (default orange) design.
    const rightBefore = await sampleSection(page, 'roof-right');
    expect(isRed(rightBefore!.rgb)).toBe(false);
    await page.getByRole('button', { name: 'Background #1f5fbf' }).click();
    await page.waitForTimeout(300);
    expect(isBlue((await sampleSection(page, 'roof-right'))!.rgb)).toBe(true);

    // Valance below the front roof is unaffected.
    await selectSection(page, 'valance-front');
    const val = await sampleSection(page, 'valance-front');
    expect(isRed(val!.rgb)).toBe(false);

    await selectSection(page, 'roof-front');
    expect(isRed((await sampleSection(page, 'roof-front'))!.rgb)).toBe(true);
    const cfg = await savedConfig(page);
    expect(cfg.sections['roof-front'].backgroundColor).toBe('#c8102e');
    expect(cfg.sections['roof-right'].backgroundColor).toBe('#1f5fbf');
    expect(cfg.sections['roof-back'].backgroundColor).toBe('#f2a72d');
    expect(cfg.sections['valance-front'].backgroundColor).toBe('#1d2433');
    await page.screenshot({ path: `${SHOTS}/02-sections.png` });
  });
});

test.describe('Test 3 – text customisation', () => {
  test('add, edit, move, resize and rotate text with live 3D updates', async ({ page }) => {
    await gotoReady(page);
    await selectSection(page, 'roof-front');
    const shot0 = await capture3d(page);
    await page.getByTestId('add-text').click();
    await page.getByTestId('text-content').fill('HELLO TENT');
    await page.waitForTimeout(300);
    const shot1 = await capture3d(page);
    expect(shot1).not.toBe(shot0);

    let cfg = await savedConfig(page);
    let t = cfg.sections['roof-front'].objects[0] as any;
    expect(t.type).toBe('text');
    expect(t.content).toBe('HELLO TENT');

    // Move: drag from the object's centre.
    const c = await canvasPoint(page, t.positionX, t.positionY);
    await drag(page, c, { x: c.x - 60, y: c.y + 20 });
    cfg = await savedConfig(page);
    const moved = cfg.sections['roof-front'].objects[0] as any;
    expect(moved.positionX).toBeLessThan(t.positionX - 40);
    expect(moved.positionY).toBeGreaterThan(t.positionY + 10);
    t = moved;

    // Resize: drag the bottom-right handle outward.
    const se = await canvasPoint(page, t.positionX + (t.width * t.scale) / 2, t.positionY + (t.height * t.scale) / 2);
    await drag(page, se, { x: se.x + 40, y: se.y + 15 });
    cfg = await savedConfig(page);
    const resized = cfg.sections['roof-front'].objects[0] as any;
    expect(resized.scale).toBeGreaterThan(1.1);
    t = resized;

    // Rotate: drag the round handle above the box to the right.
    const rot = await canvasPoint(page, t.positionX, t.positionY - (t.height * t.scale) / 2);
    const rotHandle = { x: rot.x, y: rot.y - 28 };
    await drag(page, rotHandle, { x: rotHandle.x + 80, y: rotHandle.y + 40 });
    cfg = await savedConfig(page);
    const rotated = cfg.sections['roof-front'].objects[0] as any;
    expect(Math.abs(rotated.rotation)).toBeGreaterThan(10);
    expect(await capture3d(page)).not.toBe(shot1);

    // Undo restores the previous rotation.
    await page.getByRole('button', { name: 'Undo' }).click();
    cfg = await savedConfig(page);
    expect((cfg.sections['roof-front'].objects[0] as any).rotation).toBe(t.rotation);
    await page.screenshot({ path: `${SHOTS}/03-text.png` });
  });
});

test.describe('Test 4 – image customisation', () => {
  test('upload, position, resize, delete an image; reject invalid files', async ({ page }) => {
    await gotoReady(page);
    await selectSection(page, 'valance-front');
    const before = await capture3d(page);
    await page.getByTestId('image-input').setInputFiles('tests/fixtures/logo.png');
    await expect(page.getByTestId('layer-list')).toContainText('logo.png');
    await page.waitForTimeout(500);
    const withImage = await capture3d(page);
    expect(withImage).not.toBe(before);

    await page.getByTestId('pos-x').fill('200');
    await page.getByTestId('scale').fill('1.5');
    await page.waitForTimeout(300);
    let cfg = await savedConfig(page);
    const img = cfg.sections['valance-front'].objects[0] as any;
    expect(img.type).toBe('image');
    expect(img.positionX).toBe(200);
    expect(img.scale).toBe(1.5);
    expect(cfg.assets[img.assetReference].fileName).toBe('logo.png');
    expect(await capture3d(page)).not.toBe(withImage);
    await page.screenshot({ path: `${SHOTS}/04-image.png` });

    await page.getByTestId('delete-object').click();
    cfg = await savedConfig(page);
    expect(cfg.sections['valance-front'].objects).toHaveLength(0);

    // SVG is rasterised and accepted; text files are rejected with a message.
    await page.getByTestId('image-input').setInputFiles('tests/fixtures/logo.svg');
    await expect(page.getByTestId('layer-list')).toContainText('logo.svg');
    await page.getByTestId('image-input').setInputFiles('tests/fixtures/bad.txt');
    await expect(page.getByRole('alert').filter({ hasText: 'Unsupported file type' })).toBeVisible();
  });
});

test.describe('Test 5 – configuration serialisation', () => {
  test('export, reset and re-import restores every section; autosave survives reload', async ({ page }) => {
    await gotoReady(page);
    await page.getByLabel('Three 10ft Side Walls – Double Sided Print').check();
    await selectSection(page, 'roof-back');
    await page.getByRole('button', { name: 'Background #0b6e4f' }).click();
    await page.getByTestId('add-text').click();
    await page.getByTestId('text-content').fill('BACK ROOF');
    await selectSection(page, 'wall-left');
    await page.getByTestId('image-input').setInputFiles('tests/fixtures/logo.png');
    await expect(page.getByTestId('layer-list')).toContainText('logo.png');
    const original = await savedConfig(page);

    await page.locator('summary', { hasText: 'Design file' }).click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-json').click()]);
    const file = `test-results/${dl.suggestedFilename()}`;
    await dl.saveAs(file);
    const exported = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(exported.schemaVersion).toBe(1);
    expect(exported.sections['roof-back'].objects[0].content).toBe('BACK ROOF');
    expect(Object.keys(exported.assets)).toHaveLength(1);
    expect(JSON.stringify(exported)).not.toMatch(/"isMesh"|"uuid"/); // no Three.js objects leak in

    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'New design' }).click();
    let cfg = await savedConfig(page);
    expect(cfg.sections['roof-back'].objects).toHaveLength(0);
    expect(cfg.selectedOptions.sideWalls).toBe('none');

    await page.getByTestId('import-json').setInputFiles(file);
    cfg = await savedConfig(page);
    expect(cfg.selectedOptions).toEqual(original.selectedOptions);
    expect(cfg.sections).toEqual(original.sections);

    await persistedConfig(page); // let autosave settle before reloading
    await page.reload();
    await expect(page.getByTestId('viewer-stage')).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
    cfg = await savedConfig(page);
    expect(cfg.sections['wall-left'].objects).toHaveLength(1);
    const meshes = await page.evaluate(() => (window as any).__canopyScene.debugMeshes());
    expect(meshes.find((m: any) => m.meshId === 'proc:wall:left:outer').visible).toBe(true);
    expect(meshes.find((m: any) => m.meshId === 'proc:wall:left:inner').texture).toBe('section:wall-left'); // double sided
    await page.screenshot({ path: `${SHOTS}/05-restored.png` });
  });
});

test.describe('Test 6 – pricing', () => {
  test('price recalculates via the pricing API for variant, options, artwork and quantity', async ({ page }) => {
    await gotoReady(page);
    const total = page.getByTestId('price-total');
    await expect(total).toHaveText('$899.00');
    await page.getByLabel('10x10 Canopy with Light Up Frame').check();
    await expect(total).toHaveText('$1,499.00');
    await page.getByLabel('Three 10ft Side Walls – Double Sided Print').check();
    await expect(total).toHaveText('$2,398.00');
    await page.getByLabel('Half Walls (Set of 2) – Single Sided Print').check();
    await expect(total).toHaveText('$2,647.00');
    await page.getByTestId('add-text').click(); // artwork on one panel: +$12
    await expect(total).toHaveText('$2,659.00');
    await page.getByTestId('quantity').fill('5'); // 10% discount
    await expect(total).toHaveText('$11,965.50');
    await page.getByTestId('toggle-breakdown').click();
    await expect(page.getByTestId('price-breakdown')).toContainText('Quantity discount');

    // Error state from the service is shown and recoverable.
    await page.route('**/api/pricing/quote', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INTERNAL', message: 'Pricing backend down' } }) }));
    await page.getByTestId('quantity').fill('6');
    await expect(page.getByText('Price unavailable: Pricing backend down')).toBeVisible();
    await expect(page.getByTestId('add-to-cart')).toBeDisabled();
    await page.unroute('**/api/pricing/quote');
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(total).toHaveText('$14,358.60');

    // Server-side validation rejects bad input.
    const res = await page.request.post('/api/pricing/quote', { data: { productId: 'gid://shopify/Product/8800000000001', variant: 'x', quantity: 0, selectedOptions: { size: 'huge' }, customizationDetails: { sections: [], uniqueImageAssets: 0 } } });
    expect(res.status()).toBe(400);
    expect((await res.json()).error.details.join(' ')).toContain('quantity');
  });
});

test.describe('Test 7 – PDF', () => {
  test('generates a PDF with product details, options, design data and price', async ({ page }) => {
    await gotoReady(page);
    await page.getByLabel('One 10ft Side Wall – Single Sided Print').check();
    await selectSection(page, 'roof-front');
    await page.getByTestId('add-text').click();
    await page.getByTestId('text-content').fill('PDF CHECK');
    await page.getByTestId('image-input').setInputFiles('tests/fixtures/logo.png');
    await expect(page.getByTestId('layer-list')).toContainText('logo.png');
    await expect(page.getByTestId('price-total')).toHaveText('$1,165.00'); // 899 + 229 + 12 + 25
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-pdf').click()]);
    const file = `test-results/${dl.suggestedFilename()}`;
    await dl.saveAs(file);
    const head = fs.readFileSync(file).subarray(0, 5).toString();
    expect(head).toBe('%PDF-');
    expect(fs.statSync(file).size).toBeGreaterThan(80_000); // contains raster previews
    const text = pdfText(file);
    for (const s of ['10x10 Custom Logo Canopy Tent', 'gid://shopify/Product/8800000000001', 'One 10ft Side Wall - Single Sided Print', '"PDF CHECK"', 'logo.png', 'Background #F2A72D', '$1,165.00', 'Side wall - Back', 'Reference CFG-'])
      expect(text, `PDF contains ${s}`).toContain(s);
    const images = (fs.readFileSync(file, 'latin1').match(/\/Subtype \/Image/g) ?? []).length;
    // 4 3D views + section previews + logo; jsPDF stores byte-identical images once (untouched panels look the same).
    expect(images).toBeGreaterThanOrEqual(8);
    expect((fs.readFileSync(file, 'latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});

test.describe('Test 8 – cart', () => {
  test('adds the configured product with variant, configuration reference and price', async ({ page }) => {
    await gotoReady(page);
    await page.getByLabel('10x10 Canopy Only (No Frame)').check();
    await page.getByTestId('quantity').fill('2');
    await expect(page.getByTestId('price-total')).toHaveText('$1,043.10'); // 549*2 - 5%
    await page.getByTestId('add-to-cart').click();
    const drawer = page.getByTestId('cart-drawer');
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId('cart-line')).toHaveCount(1);
    await expect(page.getByTestId('cart-variant')).toHaveText(/^gid:\/\/shopify\/ProductVariant\/\d+$/);
    await page.getByText(/Line-item properties/).click();
    const props = page.getByTestId('cart-properties');
    await expect(props).toContainText('10x10 Canopy Only (No Frame)');
    await expect(props).toContainText('_config_ref');
    await expect(props).toContainText('_quote_id');
    await expect(page.getByTestId('cart-total')).toHaveText('$1,043.10');
    await expect(page.getByTestId('cart-count')).toHaveText('2');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('canopy-configurator:mock-cart')!));
    const ref = stored[0].properties._config_ref;
    expect(ref).toMatch(/^CFG-\d{8}-[A-Z0-9]+-[A-Z0-9]+$/);
    const snapshot = await page.evaluate((r) => JSON.parse(localStorage.getItem('canopy-configurator:snapshots')!)[r], ref);
    expect(JSON.parse(snapshot).selectedOptions.size).toBe('canopy-only');
    await page.screenshot({ path: `${SHOTS}/08-cart.png` });
  });
});

test.describe('Test 10 – currency switcher', () => {
  test('switches USD ⇄ INR for quotes, option hints, PDF and cart; refuses mixed-currency carts', async ({ page }) => {
    await gotoReady(page);
    const total = page.getByTestId('price-total');
    await expect(total).toHaveText('$899.00');
    await expect(page.getByTestId('currency-USD')).toHaveAttribute('aria-checked', 'true');

    await page.getByTestId('currency-INR').click();
    await expect(page.getByTestId('currency-INR')).toHaveAttribute('aria-checked', 'true');
    await expect(total).toHaveText('₹76,415.00'); // 899 × 85
    await page.getByLabel('10x10 Canopy with Light Up Frame').check();
    await expect(total).toHaveText('₹1,27,415.00'); // (549 + 950) × 85, Indian digit grouping
    await expect(page.getByTestId('option-group-sideWalls')).toContainText('+₹19,465.00'); // 229 × 85
    await page.getByTestId('toggle-breakdown').click();
    await expect(page.getByTestId('price-breakdown')).toContainText('85 INR = 1 USD');

    // The choice survives a reload (wait for the debounced design autosave first).
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(page.getByTestId('viewer-stage')).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
    await expect(total).toHaveText('₹1,27,415.00');

    // PDF fonts cannot draw ₹, so the PDF writes the ISO code.
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-pdf').click()]);
    const file = `test-results/${dl.suggestedFilename()}`;
    await dl.saveAs(file);
    const text = pdfText(file);
    expect(text).toMatch(/INR\s1,27,415\.00/);
    expect(text).toContain('fixed mock rate of 85 INR = 1 USD');

    // Cart line carries the quote currency.
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByTestId('cart-total')).toHaveText('₹1,27,415.00');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('canopy-configurator:mock-cart')!));
    expect(stored[0].properties._quote_currency).toBe('INR');
    await page.keyboard.press('Escape');

    // A cart has one currency: adding a USD line to an INR cart is refused.
    await page.getByTestId('currency-USD').click();
    await expect(total).toHaveText('$1,499.00');
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByRole('alert').filter({ hasText: 'Your cart is priced in INR' })).toBeVisible();
    await expect(page.getByTestId('cart-count')).toHaveText('1');

    // ?currency= in the URL overrides the saved choice (useful when embedding).
    await page.goto('/?currency=INR');
    await expect(page.getByTestId('viewer-stage')).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
    await expect(page.getByTestId('currency-INR')).toHaveAttribute('aria-checked', 'true');
    await page.screenshot({ path: `${SHOTS}/10-currency-inr.png` });
  });
});

test.describe('Test 9 – responsive layouts', () => {
  for (const vp of [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'tablet', width: 820, height: 1180 },
    { name: 'mobile', width: 390, height: 844 },
  ]) {
    test(`${vp.name} ${vp.width}x${vp.height}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoReady(page);
      const m = await page.evaluate(() => {
        const c = document.querySelector('.viewer-canvas') as HTMLCanvasElement;
        const r = c.getBoundingClientRect();
        return { overflowX: document.documentElement.scrollWidth - window.innerWidth, cw: r.width, ch: r.height };
      });
      expect(m.overflowX).toBeLessThanOrEqual(0);
      expect(m.cw).toBeGreaterThan(200);
      expect(m.ch).toBeGreaterThan(200);
      await expect(page.getByTestId('add-to-cart')).toBeVisible();
      await expect(page.getByTestId('design-canvas')).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/09-${vp.name}.png`, fullPage: false });
      if (vp.name === 'mobile') {
        await page.getByRole('button', { name: 'Options' }).click();
        await expect(page.getByTestId('option-group-size')).toBeVisible();
        await page.screenshot({ path: `${SHOTS}/09-mobile-options.png` });
      }
    });
  }

  test('works inside an iframe', async ({ page }) => {
    await page.goto('/embed-demo.html');
    const frame = page.frameLocator('iframe');
    await expect(frame.getByTestId('viewer-stage')).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
    await expect(frame.getByTestId('price-total')).toHaveText('$899.00');
    await page.screenshot({ path: `${SHOTS}/09-iframe.png` });
  });
});
