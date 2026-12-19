import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfiguratorProvider, useConfigurator } from './state/ConfiguratorContext';
import { canopy10x10 } from './config/products/canopy10x10';
import { Viewer3D, type ViewerHandle } from './components/Viewer3D';
import { OptionsPanel } from './components/OptionsPanel';
import { SectionList } from './components/SectionList';
import { EditorPanel } from './components/EditorPanel';
import { SummaryBar } from './components/SummaryBar';
import { CartDrawer } from './components/CartDrawer';
import { usePriceQuote } from './hooks/usePriceQuote';
import { getCartAdapter, type Cart } from './services/cart';
import { isEmbedded, postToParent } from './services/embed';
import { CURRENCIES, type CurrencyCode } from './services/pricing/engine';

type MobileTab = 'options' | 'design';
interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'error';
}

/** Segmented USD / INR control. Changing it re-requests the quote in the new currency. */
function CurrencySwitcher() {
  const { currency, setCurrency } = useConfigurator();
  return (
    <div className="currency-switch" role="radiogroup" aria-label="Currency" data-testid="currency-switch">
      {(Object.keys(CURRENCIES) as CurrencyCode[]).map((code) => (
        <button
          key={code}
          type="button"
          role="radio"
          aria-checked={currency === code}
          className={currency === code ? 'on' : ''}
          onClick={() => setCurrency(code)}
          title={CURRENCIES[code].label}
          data-testid={`currency-${code}`}
        >
          {code} {CURRENCIES[code].symbol}
        </button>
      ))}
    </div>
  );
}

function Configurator() {
  const { product, dispatch } = useConfigurator();
  const viewerRef = useRef<ViewerHandle>(null);
  const quote = usePriceQuote();
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [tab, setTab] = useState<MobileTab>('design');
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 4000);
  }, []);

  useEffect(() => {
    getCartAdapter().getCart().then(setCart).catch(() => setCart(null));
    postToParent({ type: 'canopy:ready' });
  }, []);

  useEffect(() => {
    if (quote.quote) postToParent({ type: 'canopy:price', total: quote.quote.total, currency: quote.quote.currency });
  }, [quote.quote]);

  // Global undo/redo shortcuts (ignored while typing in form fields).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.matches('input, textarea, select, [contenteditable]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'REDO' : 'UNDO' });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        dispatch({ type: 'REDO' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch]);

  return (
    <div className={`app ${isEmbedded ? 'embedded' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <img src="/favicon.svg" alt="" width={26} height={26} />
          <div>
            <h1>{product.productName}</h1>
            <p className="muted tiny">Design every panel · live 3D preview</p>
          </div>
        </div>
        <div className="topbar-actions">
        <CurrencySwitcher />
        <button className="btn ghost cart-btn" onClick={() => setCartOpen(true)} data-testid="open-cart" aria-label={`Open cart, ${cart?.itemCount ?? 0} items`}>
          Cart <span className="count" data-testid="cart-count">{cart?.itemCount ?? 0}</span>
        </button>
        </div>
      </header>

      <nav className="mobile-tabs" aria-label="Configurator sections">
        <button className={tab === 'options' ? 'on' : ''} onClick={() => setTab('options')}>Options</button>
        <button className={tab === 'design' ? 'on' : ''} onClick={() => setTab('design')}>Design</button>
      </nav>

      <main className={`layout tab-${tab}`}>
        <aside className="col-left">
          <OptionsPanel />
          <SectionList />
        </aside>
        <div className="col-center">
          <Viewer3D ref={viewerRef} />
        </div>
        <aside className="col-right">
          <div className="mobile-only"><SectionList /></div>
          <EditorPanel />
        </aside>
      </main>

      <SummaryBar
        quote={quote}
        viewerRef={viewerRef}
        notify={notify}
        onCartUpdated={(c, msg) => {
          setCart(c);
          notify(msg);
          setCartOpen(true);
        }}
      />

      <CartDrawer open={cartOpen} cart={cart} onClose={() => setCartOpen(false)} onChange={setCart} />

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>{t.message}</div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ConfiguratorProvider product={canopy10x10}>
      <Configurator />
    </ConfiguratorProvider>
  );
}
