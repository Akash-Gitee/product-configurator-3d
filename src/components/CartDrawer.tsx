import { useEffect, useRef } from 'react';
import { getCartAdapter, type Cart } from '../services/cart';
import { formatMoney } from '../services/pricing/client';

interface Props {
  open: boolean;
  cart: Cart | null;
  onClose: () => void;
  onChange: (cart: Cart) => void;
}

export function CartDrawer({ open, cart, onClose, onChange }: Props) {
  const adapter = getCartAdapter();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Cart" onClick={(e) => e.stopPropagation()} data-testid="cart-drawer">
        <header className="drawer-head">
          <h2>Cart</h2>
          <button ref={closeRef} className="btn ghost small" onClick={onClose} aria-label="Close cart">✕</button>
        </header>
        {adapter.isMock && <p className="alert warn tiny">{adapter.name}: demonstrates the Shopify cart flow – it is not connected to a store.</p>}
        {!cart || cart.lines.length === 0 ? (
          <div className="empty">Your cart is empty.</div>
        ) : (
          <>
            <ul className="cart-lines">
              {cart.lines.map((l) => (
                <li key={l.lineId} className="cart-line" data-testid="cart-line">
                  {l.thumbnail && <img src={l.thumbnail} alt="" />}
                  <div className="cart-line-body">
                    <strong>{l.title}</strong>
                    <span className="small">{l.variantTitle}</span>
                    <span className="tiny muted">Variant: <code data-testid="cart-variant">{l.merchandiseId}</code></span>
                    <details>
                      <summary className="tiny">Line-item properties ({Object.keys(l.properties).length})</summary>
                      <dl className="props-list" data-testid="cart-properties">
                        {Object.entries(l.properties).map(([k, v]) => (
                          <div key={k} className={k.startsWith('_') ? 'hidden-prop' : ''}>
                            <dt>{k}</dt>
                            <dd>{v}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                    <span className="small">
                      {l.quantity} × {formatMoney(l.quotedUnitPrice, l.currency)} = <strong>{formatMoney(l.quantity * l.quotedUnitPrice, l.currency)}</strong>
                    </span>
                  </div>
                  <button className="btn ghost small" onClick={async () => onChange(await adapter.removeLine(l.lineId))} aria-label="Remove line">Remove</button>
                </li>
              ))}
            </ul>
            <footer className="drawer-foot">
              <div className="row">
                <span>Estimated total ({cart.itemCount} item{cart.itemCount > 1 ? 's' : ''})</span>
                <strong data-testid="cart-total">{formatMoney(cart.estimatedTotal, cart.currency)}</strong>
              </div>
              <p className="tiny muted">Final prices are always set by the store at checkout. Properties starting with “_” are hidden from the customer but stored on the order.</p>
              <button className="btn primary block" disabled={adapter.isMock} title={adapter.isMock ? 'Checkout requires a real Shopify store' : undefined}>
                Checkout {adapter.isMock && '(requires Shopify store)'}
              </button>
              <button className="btn ghost small block" onClick={async () => onChange(await adapter.clear())}>Clear cart</button>
            </footer>
          </>
        )}
      </aside>
    </div>
  );
}
