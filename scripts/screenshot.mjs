// Dev helper: screenshot the app. Usage: node scripts/screenshot.mjs <url> <out.png> [width] [height]
import { chromium } from '@playwright/test';
const [url, out, w = '1440', h = '900'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(url);
await page.waitForSelector('[data-testid=viewer-stage][data-state=ready], [data-testid=viewer-stage][data-state=error]', { timeout: 90000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: out });
console.log('state', await page.getAttribute('[data-testid=viewer-stage]', 'data-state'));
console.log(JSON.stringify(await page.evaluate(() => window.__canopyModelInfo)));
console.log(logs.join('\n'));
await browser.close();
