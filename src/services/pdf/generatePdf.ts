import { jsPDF } from 'jspdf';
import type { ProductDefinition, SectionDefinition } from '../../config/productTypes';
import type { DesignObject, ProductConfiguration, SectionConfiguration } from '../../types/configuration';
import type { PricingQuoteResponse } from '../pricing/types';
import { activeSections } from '../../state/configFactory';
import { configurationReference } from '../../state/serialization';
import { printAreaPath, renderSectionToCanvas, sortedObjects } from '../../editor/renderDesign';
import { preloadAssets } from '../assets/imageCache';
import { formatMoneyForPdf } from '../pricing/client';

export interface PdfCaptures {
  main: string | null;
  views: { label: string; dataUrl: string }[];
}

const PAGE_W = 210;
const PAGE_H = 297;
const M = 14;
const CONTENT_W = PAGE_W - M * 2;
const INK = '#1d2433';
const MUTED = '#6b7280';
const ACCENT = '#e8501c';
/** Pixel size the main 3D view is captured at (see SummaryBar). */
export const MAIN_CAPTURE = { w: 1400, h: 880 };

/** Standard PDF fonts are WinAnsi only – replace characters they cannot encode. */
const safe = (s: string) =>
  s
    .replace(/[–—]/g, '-')
    .replace(/×/g, 'x')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Section preview for print: shows the actual printed shape (roof triangle) on a neutral backdrop. */
function sectionPreview(section: SectionConfiguration, def: SectionDefinition, assets: ProductConfiguration['assets']): string {
  const c = renderSectionToCanvas(section, assets, 1000);
  const ctx = c.getContext('2d')!;
  const k = c.width / section.designWidth;
  ctx.save();
  ctx.setTransform(k, 0, 0, k, 0, 0); // absolute, not cumulative with the renderer's transform
  if (def.printArea === 'roof-triangle') {
    ctx.beginPath();
    ctx.rect(0, 0, section.designWidth, section.designHeight);
    printAreaPath(ctx, 'roof-triangle', section.designWidth, section.designHeight, false);
    ctx.fillStyle = 'rgba(243,244,246,0.92)';
    ctx.fill('evenodd');
  }
  printAreaPath(ctx, def.printArea, section.designWidth, section.designHeight);
  ctx.lineWidth = 2 / k;
  ctx.strokeStyle = '#9ca3af';
  ctx.stroke();
  ctx.restore();
  return c.toDataURL('image/jpeg', 0.9);
}

function describeObject(o: DesignObject, assets: ProductConfiguration['assets']): { kind: string; content: string; style: string } {
  if (o.type === 'text') {
    return {
      kind: 'Text',
      content: `"${o.content.replace(/\n/g, ' / ')}"`,
      style: `${o.fontFamily} ${o.fontSize}px ${o.fontWeight === 700 ? 'bold' : 'regular'}${o.fontStyle === 'italic' ? ' italic' : ''}, ${o.color.toUpperCase()}${o.strokeColor ? `, outline ${o.strokeColor.toUpperCase()}` : ''}`,
    };
  }
  const a = assets[o.assetReference];
  return {
    kind: 'Image',
    content: o.content,
    style: a ? `${a.width}x${a.height}px ${a.mimeType.replace('image/', '').toUpperCase()}, ${(a.sizeBytes / 1024).toFixed(0)} KB upload` : 'asset missing',
  };
}

export async function generateConfigurationPdf(product: ProductDefinition, config: ProductConfiguration, quote: PricingQuoteResponse | null, captures: PdfCaptures): Promise<{ blob: Blob; fileName: string; configRef: string }> {
  await preloadAssets(Object.values(config.assets));
  const configRef = configurationReference(config);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: `${product.productName} – ${configRef}`, subject: 'Product configuration summary', creator: 'Canopy 3D Configurator' });
  let y = M;

  const text = (s: string, x: number, yy: number, opts: { size?: number; bold?: boolean; color?: string; align?: 'left' | 'right' | 'center'; maxWidth?: number } = {}) => {
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
    doc.setFontSize(opts.size ?? 9);
    doc.setTextColor(opts.color ?? INK);
    doc.text(safe(s), x, yy, { align: opts.align, maxWidth: opts.maxWidth });
  };
  const ensure = (h: number) => {
    if (y + h > PAGE_H - M - 8) {
      doc.addPage();
      y = M;
    }
  };
  const heading = (s: string) => {
    ensure(14);
    text(s, M, y + 5, { size: 12, bold: true });
    doc.setDrawColor(ACCENT);
    doc.setLineWidth(0.6);
    doc.line(M, y + 7.5, M + 18, y + 7.5);
    y += 12;
  };
  const kv = (rows: [string, string][], colW = 46) => {
    for (const [k, v] of rows) {
      const lines = doc.splitTextToSize(safe(v), CONTENT_W - colW) as string[];
      ensure(lines.length * 4.4 + 1.5);
      text(k, M, y + 3.5, { color: MUTED });
      text(lines.join('\n'), M + colW, y + 3.5);
      y += lines.length * 4.4 + 1.5;
    }
  };

  // ---- Header
  doc.setFillColor(INK);
  doc.rect(0, 0, PAGE_W, 30, 'F');
  text('CONFIGURATION SUMMARY', M, 11, { size: 8, color: '#f2a72d', bold: true });
  text(product.productName, M, 19, { size: 16, bold: true, color: '#ffffff' });
  text(`Reference ${configRef}`, M, 25.5, { size: 9, color: '#d1d5db' });
  text(new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }), PAGE_W - M, 11, { size: 8, color: '#d1d5db', align: 'right' });
  if (quote) text(formatMoneyForPdf(quote.total, quote.currency), PAGE_W - M, 21, { size: 16, bold: true, color: '#ffffff', align: 'right' });
  text('Prototype - mock pricing, not a commercial quote', PAGE_W - M, 25.5, { size: 7, color: '#f2a72d', align: 'right' });
  y = 36;

  // ---- 3D preview
  if (captures.main) {
    const h = CONTENT_W * (MAIN_CAPTURE.h / MAIN_CAPTURE.w);
    doc.setDrawColor('#e5e7eb');
    doc.addImage(captures.main, 'PNG', M, y, CONTENT_W, h, undefined, 'FAST');
    doc.rect(M, y, CONTENT_W, h);
    y += h + 2;
    if (captures.views.length) {
      const gap = 4;
      const w = (CONTENT_W - gap * (captures.views.length - 1)) / captures.views.length;
      const vh = w * (1000 / 1400);
      ensure(vh + 8);
      captures.views.forEach((v, i) => {
        const x = M + i * (w + gap);
        doc.addImage(v.dataUrl, 'PNG', x, y, w, vh, undefined, 'FAST');
        doc.rect(x, y, w, vh);
        text(v.label, x, y + vh + 4, { size: 7, color: MUTED });
      });
      y += vh + 8;
    }
  } else {
    text('3D preview was not available when this PDF was generated.', M, y + 4, { color: MUTED });
    y += 10;
  }

  // ---- Product & options
  heading('Product & options');
  const opt = (gid: string) => product.optionGroups.find((g) => g.id === gid)?.values.find((v) => v.id === config.selectedOptions[gid])?.label ?? '-';
  kv([
    ['Product', product.productName],
    ['Product ID', config.productId],
    ['Variant ID', `${config.variant}  (mock Shopify variant)`],
    ['Size', opt('size')],
    ['Side walls', opt('sideWalls')],
    ['Half walls', opt('halfWalls')],
    ['Quantity', String(config.quantity)],
    ['Configuration ref', configRef],
    ['3D model asset', product.modelAssets.find((m) => m.id === config.metadata.modelAssetId)?.label ?? config.metadata.modelAssetId],
  ]);
  y += 3;

  // ---- Pricing
  heading('Price');
  if (quote) {
    for (const l of quote.lines) {
      ensure(6);
      text(l.label, M, y + 3.5);
      text(formatMoneyForPdf(l.amount, quote.currency), PAGE_W - M, y + 3.5, { align: 'right' });
      y += 5;
    }
    doc.setDrawColor('#d1d5db');
    doc.line(M, y + 1, PAGE_W - M, y + 1);
    y += 3;
    const rows: [string, string, boolean][] = [
      ['Unit price (before discount)', formatMoneyForPdf(quote.unitPrice, quote.currency), false],
      [`Subtotal (x${quote.quantity})`, formatMoneyForPdf(quote.subtotal, quote.currency), false],
    ];
    if (quote.discount) rows.push([`Quantity discount (${Math.round(quote.discountRate * 100)}%)`, `-${formatMoneyForPdf(quote.discount, quote.currency)}`, false]);
    rows.push(['Total', formatMoneyForPdf(quote.total, quote.currency), true]);
    for (const [k, v, b] of rows) {
      ensure(6);
      text(k, M, y + 4, { bold: b, size: b ? 11 : 9 });
      text(v, PAGE_W - M, y + 4, { bold: b, size: b ? 11 : 9, align: 'right' });
      y += b ? 7 : 5;
    }
    text(`Quote ${quote.quoteId} - calculated ${new Date(quote.calculatedAt).toLocaleString('en-US')} - ${quote.source === 'local-fallback' ? 'LOCAL mock estimate (pricing API unavailable)' : 'MOCK pricing service'}`, M, y + 3, { size: 7, color: MUTED });
    y += 7;
    if (quote.currency !== 'USD') {
      text(`Amounts in ${quote.currency}, converted from USD list prices at a fixed mock rate of ${quote.exchangeRate} ${quote.currency} = 1 USD.`, M, y, { size: 7, color: MUTED });
      y += 5;
    }
  } else {
    text('Price unavailable (pricing service error).', M, y + 4, { color: '#b91c1c' });
    y += 8;
  }

  // ---- Sections
  doc.addPage();
  y = M;
  heading('Section designs');
  text('Coordinates are in each section\'s logical design units (origin top-left; X/Y = element centre). Size = width x height after scale.', M, y, { size: 7.5, color: MUTED, maxWidth: CONTENT_W });
  y += 7;

  for (const def of activeSections(product, config)) {
    const s = config.sections[def.id];
    const objects = sortedObjects(s);
    const imgW = def.designWidth / def.designHeight > 3 ? CONTENT_W : 92;
    const imgH = imgW * (def.designHeight / def.designWidth);
    ensure(imgH + 22);
    text(def.label, M, y + 4, { size: 10.5, bold: true });
    text(`${def.designWidth} x ${def.designHeight} units${def.geometrySource === 'procedural' ? ' - procedural preview geometry' : ''}`, PAGE_W - M, y + 4, { size: 7.5, color: MUTED, align: 'right' });
    y += 7;
    doc.addImage(sectionPreview(s, def, config.assets), 'JPEG', M, y, imgW, imgH, undefined, 'FAST');
    doc.setDrawColor('#d1d5db');
    doc.rect(M, y, imgW, imgH);

    // Details beside (or below, for wide valances) the preview.
    const beside = imgW < CONTENT_W;
    let dx = beside ? M + imgW + 5 : M;
    let dy = beside ? y : y + imgH + 4;
    const [r, g, b] = hexToRgb(s.backgroundColor);
    doc.setFillColor(r, g, b);
    doc.setDrawColor('#9ca3af');
    doc.rect(dx, dy, 5, 5, 'FD');
    text(`Background ${s.backgroundColor.toUpperCase()}  (RGB ${r}, ${g}, ${b})`, dx + 7, dy + 4);
    dy += 8;
    text(objects.length ? `${objects.length} element(s), bottom to top:` : 'No artwork elements (colour only).', dx, dy + 3, { color: MUTED, size: 8 });
    dy += 5;
    y = beside ? Math.max(y + imgH, dy) + 3 : dy;

    if (objects.length) {
      dx = M;
      const cols = [
        { h: '#', w: 6 }, { h: 'Type', w: 12 }, { h: 'Content', w: 44 }, { h: 'Style / file', w: 52 },
        { h: 'X, Y', w: 22 }, { h: 'Size', w: 22 }, { h: 'Rot.', w: 11 }, { h: 'Scale', w: 13 },
      ];
      ensure(10);
      doc.setFillColor('#f3f4f6');
      doc.rect(M, y, CONTENT_W, 5.5, 'F');
      let cx = dx;
      for (const c of cols) {
        text(c.h, cx + 1, y + 3.8, { size: 7, bold: true, color: MUTED });
        cx += c.w;
      }
      y += 6.5;
      objects.forEach((o, i) => {
        const d = describeObject(o, config.assets);
        const cells = [
          String(i + 1),
          d.kind,
          d.content,
          d.style,
          `${Math.round(o.positionX)}, ${Math.round(o.positionY)}`,
          `${Math.round(o.width * o.scale * (o.scaleX ?? 1))} x ${Math.round(o.height * o.scale * (o.scaleY ?? 1))}`,
          `${Math.round(o.rotation * 10) / 10} deg`,
          `${Math.round(o.scale * 100) / 100}`,
        ];
        doc.setFontSize(7.5);
        const wrapped = cells.map((c, k) => doc.splitTextToSize(safe(c), cols[k].w - 2) as string[]);
        const rowH = Math.max(...wrapped.map((w) => w.length)) * 3.4 + 1.6;
        ensure(rowH);
        cx = dx;
        wrapped.forEach((w, k) => {
          text(w.join('\n'), cx + 1, y + 3, { size: 7.5 });
          cx += cols[k].w;
        });
        doc.setDrawColor('#eef0f3');
        doc.line(M, y + rowH, PAGE_W - M, y + rowH);
        y += rowH + 0.5;
      });
    }
    y += 6;
  }

  // ---- Uploaded assets
  const assets = Object.values(config.assets).filter((a) => Object.values(config.sections).some((s) => s.objects.some((o) => o.type === 'image' && o.assetReference === a.id)));
  if (assets.length) {
    heading('Uploaded artwork');
    for (const a of assets) {
      ensure(18);
      try {
        doc.addImage(a.dataUrl, a.mimeType === 'image/jpeg' ? 'JPEG' : 'PNG', M, y, 14, (14 * a.height) / a.width > 14 ? 14 : (14 * a.height) / a.width);
      } catch {
        /* unsupported image in PDF – skip thumbnail */
      }
      text(a.fileName, M + 18, y + 4, { bold: true });
      text(`${a.width} x ${a.height}px - ${a.mimeType} - ${(a.sizeBytes / 1024).toFixed(0)} KB - asset id ${a.id}`, M + 18, y + 9, { size: 7.5, color: MUTED });
      y += 17;
    }
  }

  // ---- Footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    text(`${product.productName} - ${configRef}`, M, PAGE_H - 7, { size: 7, color: MUTED });
    text(`Page ${p} of ${pages}`, PAGE_W - M, PAGE_H - 7, { size: 7, color: MUTED, align: 'right' });
  }

  return { blob: doc.output('blob'), fileName: `${configRef}.pdf`, configRef };
}
