import { useRef, useState, type RefObject } from 'react';
import { useConfigurator } from '../state/ConfiguratorContext';
import type { QuoteState } from '../hooks/usePriceQuote';
import { formatMoney } from '../services/pricing/client';
import { buildCartLine, saveConfigurationSnapshot } from '../services/cart/lineItem';
import { getCartAdapter, type Cart } from '../services/cart';
import { deserializeConfiguration, serializeConfiguration, configurationReference } from '../state/serialization';
import { createConfiguration } from '../state/configFactory';
import { postToParent } from '../services/embed';
import type { ViewerHandle } from './Viewer3D';

interface Props {
  quote: QuoteState;
  viewerRef: RefObject<ViewerHandle | null>;
  onCartUpdated: (cart: Cart, message: string) => void;
  notify: (message: string, kind?: 'info' | 'error') => void;
}

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function captureViews(viewer: ViewerHandle | null) {
  if (!viewer) return { main: null, views: [] };
  const main = viewer.capture(1400, 880); // keep in sync with MAIN_CAPTURE in generatePdf.ts
  const views = [
    { label: 'Front', view: { theta: 0.0, phi: 1.2 } },
    { label: 'Back / left', view: { theta: Math.PI + 0.7, phi: 1.15 } },
    { label: 'Top', view: { theta: 0.3, phi: 0.35 } },
  ]
    .map((v) => ({ label: v.label, dataUrl: viewer.capture(700, 500, v.view) }))
    .filter((v): v is { label: string; dataUrl: string } => !!v.dataUrl);
  return { main, views };
}

export function SummaryBar({ quote: q, viewerRef, onCartUpdated, notify }: Props) {
  const { product, config, dispatch, persistenceWarning } = useConfigurator();
  const [busy, setBusy] = useState<'pdf' | 'cart' | null>(null);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  const makePdf = async () => {
    setBusy('pdf');
    try {
      const caps = captureViews(viewerRef.current);
      // jsPDF is loaded on demand to keep it out of the initial bundle.
      const { generateConfigurationPdf } = await import('../services/pdf/generatePdf');
      const { blob, fileName } = await generateConfigurationPdf(product, config, q.quote, caps);
      download(blob, fileName);
      (window as unknown as { __lastPdf?: { fileName: string; size: number } }).__lastPdf = { fileName, size: blob.size };
      notify(`PDF summary downloaded (${fileName}).`);
    } catch (e) {
      notify(`PDF generation failed: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const addToCart = async () => {
    if (!q.quote || q.loading) return;
    setBusy('cart');
    try {
      const thumb = viewerRef.current?.capture(320, 230) ?? undefined;
      const { line, configRef } = buildCartLine(product, config, q.quote, thumb);
      const saved = saveConfigurationSnapshot(configRef, config);
      const cart = await getCartAdapter().addLine(line);
      postToParent({ type: 'canopy:cart:add', configRef, variantId: line.merchandiseId, quantity: line.quantity, quotedTotal: q.quote.total, currency: q.quote.currency });
      onCartUpdated(cart, saved ? `Added to cart · ref ${configRef}` : `Added to cart · ref ${configRef} (design snapshot too large for local storage)`);
    } catch (e) {
      notify(`Could not add to cart: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const exportJson = () => {
    download(new Blob([serializeConfiguration(config, true)], { type: 'application/json' }), `${configurationReference(config)}.json`);
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const restored = deserializeConfiguration(await file.text(), product);
      dispatch({ type: 'LOAD_CONFIGURATION', config: restored });
      notify(`Design ${restored.configId} restored.`);
    } catch (e) {
      notify(`Could not load design: ${(e as Error).message}`, 'error');
    }
  };

  const quote = q.quote;
  return (
    <footer className="summary-bar" aria-label="Price and checkout">
      <div className="price-block" aria-live="polite">
        {q.error ? (
          <div className="price-error" role="alert">
            <span>Price unavailable: {q.error}</span>
            <button className="btn ghost small" onClick={q.retry}>Retry</button>
          </div>
        ) : (
          <>
            <div className="price-line">
              <span className={`price ${q.loading ? 'stale' : ''}`} data-testid="price-total">{quote ? formatMoney(quote.total, quote.currency) : '—'}</span>
              {q.loading && <span className="spinner small" aria-label="Updating price" />}
              <span className="badge">{q.localFallback ? 'Local mock estimate' : 'Mock pricing'}</span>
            </div>
            <button className="link small" onClick={() => setShowBreakdown((s) => !s)} aria-expanded={showBreakdown} data-testid="toggle-breakdown">
              {quote ? `${formatMoney(quote.unitPrice, quote.currency)} each × ${quote.quantity}${quote.discount ? ` − ${Math.round(quote.discountRate * 100)}% qty discount` : ''}` : 'Calculating…'} · {showBreakdown ? 'hide' : 'details'}
            </button>
          </>
        )}
        {showBreakdown && quote && (
          <div className="breakdown" data-testid="price-breakdown">
            <table>
              <tbody>
                {quote.lines.map((l) => (
                  <tr key={l.code}>
                    <td>{l.label}</td>
                    <td>{formatMoney(l.amount, quote.currency)}</td>
                  </tr>
                ))}
                <tr className="sum"><td>Unit price</td><td>{formatMoney(quote.unitPrice, quote.currency)}</td></tr>
                <tr><td>Subtotal × {quote.quantity}</td><td>{formatMoney(quote.subtotal, quote.currency)}</td></tr>
                {quote.discount > 0 && <tr><td>Quantity discount</td><td>−{formatMoney(quote.discount, quote.currency)}</td></tr>}
                <tr className="sum"><td>Total</td><td>{formatMoney(quote.total, quote.currency)}</td></tr>
              </tbody>
            </table>
            <p className="tiny muted">Quote {quote.quoteId}. {q.localFallback ? 'The pricing API is unavailable; this estimate was calculated locally using the mock price table. ' : 'Illustrative prices from the mock pricing API – not the store\'s commercial prices. '}
              {quote.currency !== 'USD' && ` Converted from USD list prices at a fixed mock rate of ${quote.exchangeRate} ${quote.currency} = 1 USD.`}</p>
          </div>
        )}
      </div>

      <label className="qty">
        <span>Qty</span>
        <button className="btn ghost small" onClick={() => dispatch({ type: 'SET_QUANTITY', quantity: config.quantity - 1 })} aria-label="Decrease quantity" disabled={config.quantity <= 1}>−</button>
        <input type="number" min={1} max={500} value={config.quantity} onChange={(e) => dispatch({ type: 'SET_QUANTITY', quantity: parseInt(e.target.value, 10) })} data-testid="quantity" aria-label="Quantity" />
        <button className="btn ghost small" onClick={() => dispatch({ type: 'SET_QUANTITY', quantity: config.quantity + 1 })} aria-label="Increase quantity">+</button>
      </label>

      <div className="actions">
        <details className="menu">
          <summary className="btn ghost">Design file</summary>
          <div className="menu-list">
            <button className="btn ghost small" onClick={exportJson} data-testid="export-json">Save design (.json)</button>
            <button className="btn ghost small" onClick={() => importRef.current?.click()}>Load design…</button>
            <button
              className="btn ghost small"
              onClick={() => {
                if (window.confirm('Start a new blank design? Your current design can be restored with Undo.')) dispatch({ type: 'LOAD_CONFIGURATION', config: createConfiguration(product) });
              }}
            >
              New design
            </button>
            <input ref={importRef} type="file" accept="application/json,.json" hidden data-testid="import-json" onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        </details>
        <button className="btn secondary" onClick={makePdf} disabled={busy !== null} data-testid="download-pdf">
          {busy === 'pdf' ? 'Generating…' : 'Download PDF'}
        </button>
        <button className="btn primary" onClick={addToCart} disabled={busy !== null || !quote || q.loading || !!q.error} data-testid="add-to-cart">
          {busy === 'cart' ? 'Adding…' : 'Add to cart'}
        </button>
      </div>
      {persistenceWarning && <p className="alert warn tiny">{persistenceWarning}</p>}
    </footer>
  );
}
